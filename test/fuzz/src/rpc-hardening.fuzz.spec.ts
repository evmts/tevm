import { tevmCall, tevmContract, tevmDeal, tevmSetAccount, tevmSimulate } from '@tevm/actions'
import { createZevmEngine } from '@tevm/node'
import fc from 'fast-check'
import { type Address, type Hex, parseAbi, toHex } from 'viem'
import { describe, expect, it } from 'vitest'
import { addressArb, buildConstantReturnRuntime, u256Arb } from './arbitraries.js'
import { fcParams } from './config.js'

type Request = { method: string; params?: any }

const TOKEN: Address = '0x00000000000000000000000000000000000000b2'
const HOLDER: Address = '0x00000000000000000000000000000000000000c3'
const word = (value: bigint) => toHex(value, { size: 32 })
const rpcError = (code: number, message = 'rpc failure') => Object.assign(new Error(message), { code })

/** A hex word with random leading zeros and digit case. */
const looseWord = fc
	.tuple(u256Arb, fc.nat({ max: 64 }), fc.infiniteStream(fc.boolean()))
	.map(([value, width, upper]) => {
		const digits = [...value.toString(16).padStart(width, '0')]
		return { value, hex: `0x${digits.map((d) => (upper.next().value ? d.toUpperCase() : d)).join('')}` as Hex }
	})

describe('@tevm/actions on RPC backends that lack methods, omit fields or wrap errors', () => {
	it('fuzz: tevmSetAccount sends 32-byte words with the same numeric value', async () => {
		await fc.assert(
			fc.asyncProperty(addressArb, looseWord, looseWord, async (address, slot, value) => {
				const sent: Request[] = []
				const client = { request: async (request: Request) => sent.push(request) > 0 }
				await tevmSetAccount(client as never, { address, storage: { [slot.hex]: value.hex } })
				expect(sent).toHaveLength(1)
				const [, key, stored] = (sent[0]?.params ?? []) as Hex[]
				expect([key?.length, stored?.length]).toEqual([66, 66])
				expect([BigInt(key ?? 0), BigInt(stored ?? 0)]).toEqual([slot.value, value.value])
			}),
			fcParams('pure'),
		)
	})

	it('fuzz: tevmCall mines exactly when the first receipt is absent, whether null or undefined', async () => {
		const receipt = fc.constantFrom(null, undefined, { status: '0x1' })
		await fc.assert(
			fc.asyncProperty(receipt, receipt, addressArb, async (first, second, from) => {
				const answers = [first, second]
				let mined = 0
				const client = {
					request: async ({ method }: Request) => {
						if (method === 'eth_sendTransaction') return word(1n)
						if (method === 'evm_mine') return void mined++
						return answers.shift()
					},
				}
				const call = tevmCall(client as never, { from, to: TOKEN, addToBlockchain: true })
				const mustMine = first == null
				if (mustMine && second == null) await expect(call).rejects.toMatchObject({ txHash: word(1n) })
				else expect((await call).receipt).toEqual({ status: '0x1' })
				expect(mined).toBe(mustMine ? 1 : 0)
			}),
			fcParams('pure'),
		)
	})

	it('fuzz: tevmContract runs supplied code natively with or without an address', async () => {
		const abi = parseAbi(['function answer() view returns (uint256)'])
		const engine = createZevmEngine()
		try {
			await fc.assert(
				fc.asyncProperty(u256Arb, fc.option(addressArb, { nil: undefined }), async (value, address) => {
					const code = buildConstantReturnRuntime(value)
					const params = { abi, functionName: 'answer' as const, code }
					const result = await tevmContract(engine, address === undefined ? params : { ...params, address })
					expect(result.data).toBe(value)
				}),
				fcParams('io'),
			)
		} finally {
			await engine.close()
		}
	})

	it('fuzz: snapshot simulation stops tracing after the first call whose tracer does not exist', async () => {
		const answer = fc.constantFrom('value', 'missing', 'failure')
		await fc.assert(
			fc.asyncProperty(fc.array(fc.tuple(answer, answer), { minLength: 1, maxLength: 6 }), async (answers) => {
				let sent = 0
				let traces = 0
				const client = {
					request: async ({ method, params }: Request) => {
						if (method === 'eth_simulateV1') throw rpcError(-32601)
						if (method === 'eth_accounts') return [HOLDER]
						if (method === 'evm_snapshot') return '0x1'
						if (method === 'evm_revert') return true
						if (method === 'eth_sendTransaction') return word(BigInt(++sent))
						if (method === 'eth_getTransactionReceipt') return { status: '0x1', gasUsed: '0x1', logs: [] }
						if (method === 'debug_traceCall') {
							traces++
							const kind = answers[sent]?.[params[2].tracer === 'callTracer' ? 1 : 0]
							if (kind === 'missing') throw rpcError(-32601)
							if (kind === 'failure') throw rpcError(-32000)
							return { call: sent }
						}
						return method === 'eth_call' ? '0x' : null
					},
				}
				const calls = answers.map(() => ({ from: HOLDER, to: TOKEN }))
				const result = await tevmSimulate(client as never, { calls, trace: 'replay' })
				const firstMiss = answers.findIndex((pair) => pair.includes('missing'))
				const traced = firstMiss === -1 ? answers.length : firstMiss + 1
				expect(traces).toBe(2 * traced)
				for (const [index, call] of result.calls.entries()) {
					if (index >= traced) {
						expect(call.inspection).toBeNull()
						continue
					}
					const value = (kind: string | undefined) => (kind === 'value' ? { call: index } : null)
					expect(call.inspection).toMatchObject({
						stateDiff: value(answers[index]?.[0]),
						callTrace: value(answers[index]?.[1]),
					})
				}
			}),
			fcParams('pure'),
		)
	})

	it('fuzz: tevmDeal finds the balance slot among malformed access-list entries and dead proxy keys', async () => {
		const deadKey = fc.bigInt({ min: 1n, max: 2n ** 64n })
		const noise = fc.oneof(
			fc.constantFrom<unknown>(
				null,
				undefined,
				{},
				{ address: null },
				{ address: TOKEN },
				{ address: HOLDER, storageKeys: [word(9n)] },
			),
			deadKey.map((key) => ({ address: TOKEN.toUpperCase().replace('0X', '0x'), storageKeys: [word(key)] })),
		)
		const balanceSlot = word(2n ** 200n + 7n)
		await fc.assert(
			fc.asyncProperty(fc.array(noise, { maxLength: 8 }), fc.nat(), u256Arb, async (entries, position, amount) => {
				let stored: Hex = word(5n)
				const accessList = [...entries]
				accessList.splice(position % (entries.length + 1), 0, { address: TOKEN, storageKeys: [balanceSlot] })
				const client = {
					request: async ({ method, params }: Request) => {
						if (method === 'eth_createAccessList') return { accessList }
						if (method === 'eth_getStorageAt') return params[1] === balanceSlot ? stored : word(0n)
						if (method === 'anvil_setStorageAt') {
							expect(params[1]).toBe(balanceSlot)
							stored = params[2]
							return true
						}
						if (method !== 'eth_call') throw new Error(`unexpected ${method}`)
						const diff = params[2]?.[TOKEN]?.stateDiff
						return diff === undefined ? stored : (diff[balanceSlot] ?? '0x')
					},
				}
				expect(await tevmDeal(client as never, { erc20: TOKEN, address: HOLDER, amount })).toMatchObject({
					slot: balanceSlot,
				})
				expect(stored).toBe(word(amount))
			}),
			fcParams('pure'),
		)
	})

	it('fuzz: only an unsupported-override error, at any cause depth, selects the snapshot fallback', async () => {
		const balanceSlot = word(3n)
		await fc.assert(
			fc.asyncProperty(
				fc.nat({ max: 8 }),
				fc.constantFrom<readonly [number, string, boolean]>(
					[-32601, 'method not found', true],
					[-32602, 'invalid params', true],
					[-32004, 'unsupported', true],
					[-32000, 'State override is not supported', true],
					[-32000, 'too many arguments, want at most 2', true],
					[-32005, 'rate limited', false],
					[-32603, 'internal error', false],
				),
				async (depth, [code, message, fallback]) => {
					let error: Error = rpcError(code, message)
					for (let i = 0; i < depth; i++) error = Object.assign(new Error('wrapped'), { cause: error })
					let stored: Hex = word(5n)
					let saved = stored
					let snapshots = 0
					const client = {
						request: async ({ method, params }: Request) => {
							if (method === 'eth_call') {
								if (params[2] !== undefined) throw error
								return stored
							}
							if (method === 'eth_getStorageAt') return stored
							if (method === 'anvil_setStorageAt') stored = params[2]
							if (method === 'evm_snapshot') {
								saved = stored
								return toHex(++snapshots)
							}
							if (method === 'evm_revert') stored = saved
							return true
						},
					}
					const deal = tevmDeal(client as never, { erc20: TOKEN, address: HOLDER, amount: 77n, slot: balanceSlot })
					if (fallback) {
						expect(await deal).toMatchObject({ slot: balanceSlot })
						expect([stored, snapshots]).toEqual([word(77n), 1])
					} else {
						await expect(deal).rejects.toBe(error)
						expect([stored, snapshots]).toEqual([word(5n), 0])
					}
				},
			),
			fcParams('pure'),
		)
	})
})
