import { toolSchemas } from '@tevm/mcp'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { diffAccountState } from '../../../packages/mcp/src/diffAccountState.js'
import { netAssetChanges } from '../../../packages/mcp/src/netAssetChanges.js'
import { resolveFunction } from '../../../packages/mcp/src/resolveFunction.js'
import { fcParams } from './config.js'

type Account = { balance: string; nonce: number | bigint; code?: string; storage?: Record<string, string> }
type State = Record<string, Account>

const SESSION = '11111111-1111-4111-8111-111111111111'
const address = (index: number) => `0x${index.toString(16).padStart(40, '0')}`
const word = (value: number) => `0x${value.toString(16).padStart(64, '0')}`
const slotName = fc.constantFrom('0x0', '0x1', '0x2')

/** The same value spelled in lower or upper case hex, as different nodes return it. */
const spelled = (text: fc.Arbitrary<string>) =>
	fc.tuple(text, fc.boolean()).map(([hex, upper]) => (upper ? `0x${hex.slice(2).toUpperCase()}` : hex))
const slotValue = fc.oneof(
	fc.constantFrom(0, 1, 0xab, 0xcd).map(word),
	fc.constantFrom('0x0', '0x00', '0x1', '0x01', '0xab'),
)
const storage = fc.dictionary(slotName, spelled(slotValue), { maxKeys: 3 })
const account: fc.Arbitrary<Account> = fc
	.record({
		balance: fc.constantFrom('0x0', '0x00', '0xa', '0x0A', '0xb'),
		nonce: fc.constantFrom<number | bigint>(0, 0n, 1, 1n),
		code: fc.option(spelled(fc.constantFrom('0x', '0xab', '0xef0100')), { nil: undefined }),
		storage: fc.option(storage, { nil: undefined }),
	})
	.map(({ code, storage, ...rest }) => ({ ...rest, ...(code ? { code } : {}), ...(storage ? { storage } : {}) }))
const world = (prefix: fc.Arbitrary<number>) =>
	fc.dictionary(prefix.map(address), account, { maxKeys: 4 }) as fc.Arbitrary<State>

/** One spelling per meaning: absent and zero slots are equal, and so are absent and empty code. */
const canonical = (value: Partial<Account>) => ({
	balance: BigInt(value.balance ?? 0),
	nonce: BigInt(value.nonce ?? 0),
	code: (value.code ?? '0x').toLowerCase(),
	storage: Object.fromEntries(
		Object.entries(value.storage ?? {})
			.map(([slot, content]) => [slot, BigInt(content)] as const)
			.filter(([, content]) => content !== 0n)
			.sort(([a], [b]) => (a < b ? -1 : 1)),
	),
})
const merge = (before: Partial<Account>, delta: Partial<Account>): Partial<Account> => ({
	...before,
	...delta,
	storage: { ...before.storage, ...delta.storage },
})

type Tuple = { type: string; value: unknown }
/** ABI parameter types with a value, nesting tuples and tuple arrays. */
const { parameter } = fc.letrec<{ parameter: Tuple; tuple: Tuple }>((tie) => ({
	parameter: fc.oneof(
		{ depthSize: 'small', withCrossShrink: true },
		fc.constantFrom<Tuple>(
			{ type: 'uint256', value: '7' },
			{ type: 'bool', value: true },
			{ type: 'address', value: address(1) },
			{ type: 'bytes', value: '0x00' },
		),
		tie('tuple'),
	),
	tuple: fc
		.tuple(fc.array(tie('parameter'), { minLength: 1, maxLength: 3 }), fc.integer({ min: 0, max: 2 }))
		.map(([fields, length]) => {
			const type = `(${fields.map((field) => field.type).join(',')})`
			const value = fields.map((field) => field.value)
			return length === 0 ? { type, value } : { type: `${type}[${length}]`, value: Array(length).fill(value) }
		}),
}))

describe('@tevm/mcp state diffs, asset deltas and signatures', () => {
	it('fuzz: applying a state diff to the prestate gives the poststate, and only changes are reported', () => {
		const index = fc.integer({ min: 1, max: 5 })
		fc.assert(
			fc.property(world(index), world(index), (pre, post) => {
				const diff = diffAccountState(pre, post)
				for (const key of Object.keys(post)) {
					const before = pre[key]
					const after = post[key] as Account
					expect(canonical(merge(before ?? {}, diff.post[key] ?? {}))).toEqual(canonical(after))
					if (!before) continue
					const changed = JSON.stringify(plain(before)) !== JSON.stringify(plain(after))
					expect(Object.hasOwn(diff.post, key)).toBe(changed)
					expect(diff.pre[key]).toEqual(changed ? before : undefined)
					for (const [slot, content] of Object.entries(diff.post[key]?.storage ?? {}))
						expect(BigInt(content)).not.toBe(BigInt(before.storage?.[slot] ?? 0))
				}
				// An account that execution did not report is not a change.
				for (const key of Object.keys(pre)) if (!post[key]) expect(diff.post[key]).toBeUndefined()
			}),
			fcParams('pure', { numRuns: 1000 }),
		)
	})

	it('fuzz: asset deltas sum to zero and keep one order on every host', () => {
		const party = fc.constantFrom('0xAa', '0xb', '0xBB', '0xc')
		const transfer = fc.record({
			token: fc.constantFrom('ETH', 'a', 'B', 'c'),
			from: party,
			to: party,
			amount: fc.bigInt({ min: 0n, max: 2n ** 256n - 1n }),
		})
		fc.assert(
			fc.property(fc.array(transfer, { maxLength: 12 }), (transfers) => {
				const deltas = netAssetChanges(transfers)
				const keys = deltas.map(({ token, holder }) => `${token}:${holder}`)
				for (let i = 1; i < keys.length; i++) expect((keys[i - 1] as string) < (keys[i] as string)).toBe(true)
				const totals = new Map<string, bigint>()
				for (const { token, delta } of deltas) totals.set(token, (totals.get(token) ?? 0n) + delta)
				for (const total of totals.values()) expect(total).toBe(0n)
			}),
			fcParams('pure'),
		)
	})

	it('fuzz: every signature the ABI parser encodes passes the tool schema', () => {
		const suffix = fc.constantFrom('', ' view', ' returns (uint256)', ' view returns ((uint8,bool)[])')
		fc.assert(
			fc.property(fc.array(parameter, { maxLength: 3 }), suffix, (parameters, tail) => {
				const signature = `call(${parameters.map(({ type }) => type).join(',')})${tail}`
				const args = parameters.map(({ value }) => value)
				expect(resolveFunction(undefined, signature, undefined, args).data).toMatch(/^0x[0-9a-f]{8}/)
				const input = { session: SESSION, address: address(1), signature, args }
				expect(toolSchemas['evm_call_contract']?.safeParse(input).success, signature).toBe(true)
				if (tail !== '') return
				expect(toolSchemas['evm_call_contract']?.safeParse({ ...input, signature: `${signature}x` }).success).toBe(
					false,
				)
			}),
			fcParams('pure'),
		)
	})
})

/** `canonical` with integers as strings, for comparison through JSON. */
function plain(value: Account) {
	const { storage, ...rest } = canonical(value)
	return {
		...Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, String(item)])),
		storage: Object.entries(storage).map(([slot, content]) => `${slot}=${content}`),
	}
}
