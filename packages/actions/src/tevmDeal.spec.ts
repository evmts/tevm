import { createZevmEngine, type EngineRequest, type JsonValue, type ZevmEngine } from '@tevm/node'
import { type Address, encodeAbiParameters, type Hex, keccak256, toHex } from 'viem'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest'
import { bytecode, vyperBalanceSlot } from '../fixtures/tokens.js'
import { erc20BalanceSlotCandidates } from './erc20BalanceSlotCandidates.js'
import type { DealParams, Erc20DealResult, RpcClient } from './index.js'
import { tevmDeal, tevmDeploy, tevmGetAccount } from './index.js'
import { readErc20Balance } from './readErc20Balance.js'
import { solidityMappingSlot } from './solidityMappingSlot.js'

const holder = '0x00000000000000000000000000000000000c0ffe'
const amount = 123_456_789n * 10n ** 6n
let engine: ZevmEngine

beforeEach(() => {
	engine = createZevmEngine()
})
afterEach(async () => {
	await engine.close()
})

const deploy = async (code: Hex) => (await tevmDeploy(engine, { bytecode: code })).createdAddress as Address
const vyperSlot = (owner: Address, slot: bigint) =>
	keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }], [slot, owner]))
const namespacedSlot = (owner: Address) => solidityMappingSlot(owner, keccak256(toHex('tevm.fixtures.erc20.balances')))
/** Hide eth_createAccessList so discovery must use layout probing. */
const withoutAccessList = (client: RpcClient): RpcClient => ({
	request: (request) =>
		request.method === 'eth_createAccessList' ? Promise.reject(new Error('Method not found')) : client.request(request),
})

const withoutOverrides = (request: EngineRequest) =>
	request.method === 'eth_call' && (request.params as JsonValue[]).length === 3
const unsupportedOverrides = Object.assign(new Error('Too many arguments'), { code: -32602 })
const storage = (erc20: Address, slot: Hex) =>
	engine.request({ method: 'eth_getStorageAt', params: [erc20, slot, 'latest'] })

describe('tevmDeal ERC-20 slot discovery', () => {
	it.each([
		['slot 0 (OpenZeppelin v4)', bytecode.Token0, (owner: Address) => solidityMappingSlot(owner, 0n)],
		['slot 3 (WETH9)', bytecode.Token3, (owner: Address) => solidityMappingSlot(owner, 3n)],
		['slot 9 (USDC FiatToken)', bytecode.Token9, (owner: Address) => solidityMappingSlot(owner, 9n)],
		['Vyper keccak(slot, key)', bytecode.VyperToken, (owner: Address) => vyperSlot(owner, vyperBalanceSlot)],
		['ERC-7201 namespace', bytecode.NamespacedToken, namespacedSlot],
	])('finds the balance at %s from the access list', async (_name, code, expected) => {
		const erc20 = await deploy(code)
		const result = await tevmDeal(engine, { erc20, address: holder, amount })
		expect(result).toEqual({ address: holder, erc20, amount, slot: expected(holder) })
		expect(await readErc20Balance(engine, erc20, holder)).toBe(amount)
	})

	it.each([
		['slot 9', bytecode.Token9, (owner: Address) => solidityMappingSlot(owner, 9n)],
		['Vyper order', bytecode.VyperToken, (owner: Address) => vyperSlot(owner, vyperBalanceSlot)],
	])('probes %s when the backend cannot build access lists', async (_name, code, expected) => {
		const erc20 = await deploy(code)
		const result = await tevmDeal(withoutAccessList(engine), { erc20, address: holder, amount })
		expect(result.slot).toBe(expected(holder))
		expect(await readErc20Balance(engine, erc20, holder)).toBe(amount)
	})

	it('proves the slot with a sentinel when the amount equals the current balance', async () => {
		const erc20 = await deploy(bytecode.Token3)
		const [deployer] = (await engine.request({ method: 'eth_accounts' })) as Address[]
		const current = await readErc20Balance(engine, erc20, deployer!)
		expect(current).toBe(1000n * 10n ** 18n)
		const result = await tevmDeal(withoutAccessList(engine), { erc20, address: deployer!, amount: current })
		expect(result.slot).toBe(solidityMappingSlot(deployer!, 3n))
		expect(await readErc20Balance(engine, erc20, deployer!)).toBe(current)
	})

	it('proves an explicit mapping slot number or storage key', async () => {
		const erc20 = await deploy(bytecode.Token9)
		expect((await tevmDeal(engine, { erc20, address: holder, amount: 5n, slot: 9 })).slot).toBe(
			solidityMappingSlot(holder, 9n),
		)
		expect(await readErc20Balance(engine, erc20, holder)).toBe(5n)
		await tevmDeal(engine, { erc20, address: holder, amount: 6n, slot: 9n })
		await tevmDeal(engine, { erc20, address: holder, amount: 7n, slot: solidityMappingSlot(holder, 9n) })
		expect(await readErc20Balance(engine, erc20, holder)).toBe(7n)
	})

	it('rejects an unrelated slot even when the target already equals the balance', async () => {
		const erc20 = await deploy(bytecode.Token9)
		await tevmDeal(engine, { erc20, address: holder, amount: 23n, slot: 9 })
		const wrong = solidityMappingSlot(holder, 2n)
		await engine.request({ method: 'anvil_setStorageAt', params: [erc20, wrong, toHex(11n, { size: 32 })] })
		await expect(tevmDeal(engine, { erc20, address: holder, amount: 23n, slot: wrong })).rejects.toThrow(
			'does not hold the full balance',
		)
		expect(await storage(erc20, wrong)).toBe(toHex(11n, { size: 32 }))
	})

	it('rejects a multiplier slot for a zero deal and partially read words', async () => {
		// Return slot 0 multiplied by slot 1, the low byte of slot 0, or slot 0 with its low bit cleared.
		for (const code of [
			'0x6000546001540260005260206000f3',
			'0x60005460ff1660005260206000f3',
			'0x6000546001191660005260206000f3',
		]) {
			const erc20 = '0x0000000000000000000000000000000000000123'
			const zero = toHex(0n, { size: 32 })
			await engine.request({ method: 'anvil_setCode', params: [erc20, code] })
			await engine.request({ method: 'anvil_setStorageAt', params: [erc20, zero, toHex(0x123n, { size: 32 })] })
			await engine.request({
				method: 'anvil_setStorageAt',
				params: [erc20, toHex(1n, { size: 32 }), toHex(2n, { size: 32 })],
			})
			await expect(tevmDeal(engine, { erc20, address: holder, amount: 0n, slot: zero })).rejects.toThrow(
				'does not hold the full balance',
			)
			expect(await storage(erc20, zero)).toBe(toHex(0x123n, { size: 32 }))
		}
	})

	it('probes statelessly and sends exactly one canonical storage write', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const slot = solidityMappingSlot(holder, 0n)
		const requests: EngineRequest[] = []
		const client: RpcClient = {
			request: (request) => {
				requests.push(JSON.parse(JSON.stringify(request)))
				return engine.request(request)
			},
		}
		await tevmDeal(client, { erc20, address: holder, amount: 23n })
		expect(requests.filter(({ method }) => method.startsWith('evm_'))).toEqual([])
		const probes = requests.filter(withoutOverrides)
		expect(probes).toHaveLength(2)
		expect(probes.map(({ params }) => (params as JsonValue[])[2])).toEqual(
			['aa', '55'].map((byte) => ({ [erc20]: { stateDiff: { [slot]: `0x${byte.repeat(32)}` } } })),
		)
		expect(requests.filter(({ method }) => method === 'anvil_setStorageAt')).toEqual([
			{ method: 'anvil_setStorageAt', params: [erc20, slot, toHex(23n, { size: 32 })] },
		])
	})

	it('probes inside a snapshot only when eth_call overrides are rejected', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const slot = solidityMappingSlot(holder, 0n)
		const client: RpcClient = {
			request: (request) => {
				if (withoutOverrides(request)) return Promise.reject(unsupportedOverrides)
				return engine.request(request)
			},
		}
		await expect(tevmDeal(client, { erc20, address: holder, amount: 23n })).resolves.toMatchObject({ slot })
		expect(await readErc20Balance(engine, erc20, holder)).toBe(23n)
	})

	it.each([
		{ reverted: false, failRestore: false },
		{ reverted: 'true', failRestore: false },
		{ reverted: false, failRestore: true },
	])(
		'rejects unconfirmed snapshot cleanup ($reverted, restore failure $failRestore)',
		async ({ reverted, failRestore }) => {
			const erc20 = await deploy(bytecode.Token0)
			const slot = solidityMappingSlot(holder, 0n)
			let id: JsonValue = null
			let writes = 0
			const client: RpcClient = {
				request: async (request) => {
					if (withoutOverrides(request)) throw unsupportedOverrides
					if (request.method === 'evm_snapshot') {
						id = await engine.request(request)
						return id
					}
					if (request.method === 'evm_revert') return reverted
					if (request.method === 'anvil_setStorageAt' && ++writes === 3 && failRestore) return false
					return engine.request(request)
				},
			}
			const deal = tevmDeal(client, { erc20, address: holder, amount: 23n, slot })
			await expect(deal).rejects.toThrow(/Failed to revert snapshot 0x[\da-f]+/)
			expect(id).not.toBeNull()
			if (failRestore) {
				await expect(deal).rejects.toMatchObject({ errors: [expect.any(Error), expect.any(Error)] })
			} else {
				expect(await storage(erc20, slot)).toBe(toHex(0n, { size: 32 }))
			}
		},
	)

	it('restores the snapshot probe after an undecodable balance read', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const slot = solidityMappingSlot(holder, 0n)
		const previous = toHex(7n, { size: 32 })
		await engine.request({ method: 'anvil_setStorageAt', params: [erc20, slot, previous] })
		let probing = false
		const client: RpcClient = {
			request: async (request) => {
				if (withoutOverrides(request)) throw unsupportedOverrides
				if (request.method === 'anvil_setStorageAt') probing = true
				if (probing && request.method === 'eth_call') return '0x23'
				return engine.request(request)
			},
		}
		await expect(tevmDeal(client, { erc20, address: holder, amount: 23n, slot })).rejects.toThrow('not a uint256')
		expect(await storage(erc20, slot)).toBe(previous)
	})

	it.each(['rpc', 'malformed', 'mismatch', 'restore', 'ignored restore'])(
		'handles post-write %s failure',
		async (kind) => {
			const erc20 = await deploy(bytecode.Token0)
			const slot = solidityMappingSlot(holder, 0n)
			const amount = 23n
			const previous = toHex(7n, { size: 32 })
			await engine.request({ method: 'anvil_setStorageAt', params: [erc20, slot, previous] })
			const verificationError = new Error('Verification unavailable')
			const restoreError = new Error('Restore unavailable')
			let writing = false
			const client: RpcClient = {
				request: async (request) => {
					if (request.method === 'anvil_setStorageAt') {
						if (writing && kind === 'restore') throw restoreError
						if (writing && kind === 'ignored restore') return true
						writing = true
					}
					if (writing && request.method === 'eth_call') {
						if (kind === 'malformed') return `0x${'xx'.repeat(32)}`
						if (kind === 'mismatch') return previous
						throw verificationError
					}
					return engine.request(request)
				},
			}
			const deal = tevmDeal(client, { erc20, address: holder, amount, slot })
			switch (kind) {
				case 'rpc':
					await expect(deal).rejects.toBe(verificationError)
					break
				case 'malformed':
					await expect(deal).rejects.toThrow('not a uint256')
					break
				case 'mismatch':
					await expect(deal).rejects.toThrow('is 7 after writing 23')
					break
				case 'restore':
					await expect(deal).rejects.toMatchObject({
						errors: [verificationError, restoreError],
						message: expect.stringContaining(slot),
					})
					break
				case 'ignored restore':
					await expect(deal).rejects.toMatchObject({
						errors: [
							verificationError,
							expect.objectContaining({ message: 'Restored storage does not match the saved word' }),
						],
						message: expect.stringContaining(slot),
					})
					break
			}
			expect(await storage(erc20, slot)).toBe(kind.endsWith('restore') ? toHex(amount, { size: 32 }) : previous)
		},
	)

	it('rejects malformed saved storage before making a write', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const slot = solidityMappingSlot(holder, 0n)
		const client: RpcClient = {
			request: (request) => (request.method === 'eth_getStorageAt' ? Promise.resolve('0x1') : engine.request(request)),
		}
		await expect(tevmDeal(client, { erc20, address: holder, amount: 23n, slot })).rejects.toThrow('Invalid saved word')
		expect(await storage(erc20, slot)).toBe(toHex(0n, { size: 32 }))
	})

	it('throws a descriptive error and leaves state unchanged when balanceOf ignores storage', async () => {
		const erc20 = await deploy(bytecode.ConstantToken)
		const fallback = withoutAccessList({
			request: (request) =>
				withoutOverrides(request) ? Promise.reject(unsupportedOverrides) : engine.request(request),
		})
		const words = () => Promise.all(erc20BalanceSlotCandidates(holder, []).map((slot) => storage(erc20, slot)))
		const before = await words()
		await expect(tevmDeal(fallback, { erc20, address: holder, amount })).rejects.toThrow(
			/Could not find the balance storage slot of .* none of 44 candidate keys .* Pass an explicit slot/,
		)
		expect(await words()).toEqual(before)
		expect(await readErc20Balance(engine, erc20, holder)).toBe(7n)
	})

	it('rejects tokens whose balanceOf returns no word', async () => {
		await expect(tevmDeal(engine, { erc20: holder, address: holder, amount })).rejects.toThrow(
			`balanceOf on ${holder} returned 0x`,
		)
	})

	it('skips proxy implementation slots whose probe returns empty 0x bytes and finds the balance slot', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const proxyImplSlot = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as Hex
		const realBalanceSlot = solidityMappingSlot(holder, 0n)
		const client: RpcClient = {
			request: async (request) => {
				if (request.method === 'eth_createAccessList') {
					return { accessList: [{ address: erc20, storageKeys: [proxyImplSlot, realBalanceSlot] }] }
				}
				if (request.method === 'eth_call' && Array.isArray(request.params) && request.params.length === 3) {
					const overrides = request.params[2] as Record<string, { stateDiff?: Record<string, Hex> }>
					if (overrides[erc20]?.stateDiff?.[proxyImplSlot] !== undefined) return '0x'
				}
				return engine.request(request)
			},
		}
		const result = await tevmDeal(client, { erc20, address: holder, amount: 88n })
		expect(result).toEqual({ address: holder, erc20, amount: 88n, slot: realBalanceSlot })
		expect(await readErc20Balance(engine, erc20, holder)).toBe(88n)
	})

	it('skips candidates whose probe halts the EVM but propagates transport errors', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const haltingSlot = toHex(1234n, { size: 32 })
		const realBalanceSlot = solidityMappingSlot(holder, 0n)
		const failingProbe = (failure: Error): RpcClient => ({
			request: async (request) => {
				if (request.method === 'eth_createAccessList')
					return { accessList: [{ address: erc20, storageKeys: [haltingSlot, realBalanceSlot] }] }
				if (withoutOverrides(request)) {
					const overrides = (request.params as JsonValue[])[2] as Record<string, { stateDiff?: Record<string, Hex> }>
					if (overrides[erc20]?.stateDiff?.[haltingSlot] !== undefined) throw failure
				}
				return engine.request(request)
			},
		})
		const halt = Object.assign(new Error('invalid opcode'), { code: -32000 })
		const result = await tevmDeal(failingProbe(halt), { erc20, address: holder, amount: 88n })
		expect(result.slot).toBe(realBalanceSlot)
		expect(await readErc20Balance(engine, erc20, holder)).toBe(88n)
		const offline = new Error('offline')
		await expect(tevmDeal(failingProbe(offline), { erc20, address: holder, amount: 89n })).rejects.toBe(offline)
	})

	it('explains that packed balances are unsupported with or without an explicit slot', async () => {
		const erc20 = '0x0000000000000000000000000000000000000123'
		const slot = toHex(0n, { size: 32 })
		// Return slot 0 with bit 255 cleared, like a token that packs a flag beside the balance.
		await engine.request({ method: 'anvil_setCode', params: [erc20, '0x60005460011b60011c60005260206000f3'] })
		await expect(tevmDeal(engine, { erc20, address: holder, amount: 5n })).rejects.toThrow(
			'Balances packed with other data are not supported',
		)
		await expect(tevmDeal(engine, { erc20, address: holder, amount: 5n, slot })).rejects.toThrow(
			'in an unpacked 256-bit word',
		)
		expect(await storage(erc20, slot)).toBe(slot)
	})

	it('falls back to snapshot probing when unsupported state overrides are wrapped in an error cause', async () => {
		const erc20 = await deploy(bytecode.Token0)
		const wrapped = new Error('HTTP request failed', { cause: unsupportedOverrides })
		const client: RpcClient = {
			request: (request) => (withoutOverrides(request) ? Promise.reject(wrapped) : engine.request(request)),
		}
		const result = await tevmDeal(client, { erc20, address: holder, amount: 19n })
		expect(result.slot).toBe(solidityMappingSlot(holder, 0n))
		expect(await readErc20Balance(engine, erc20, holder)).toBe(19n)
	})

	it('keeps the native form unchanged', async () => {
		expect(await tevmDeal(engine, { address: holder, amount: 77n })).toBe(true)
		expect((await tevmGetAccount(engine, { address: holder })).balance).toBe(77n)
	})
})

it('accepts DealParams with both result types', async () => {
	const requests: EngineRequest[] = []
	const client: RpcClient = {
		request: (request) => {
			requests.push(JSON.parse(JSON.stringify(request)))
			return engine.request(request)
		},
	}
	const deal = (params: DealParams) => tevmDeal(client, params)
	expectTypeOf(deal).returns.toEqualTypeOf<Promise<JsonValue | Erc20DealResult>>()
	expect(await deal({ address: holder, amount: 0n })).toBe(true)
	expect(requests).toEqual([{ method: 'anvil_setBalance', params: [holder, '0x0'] }])
})
