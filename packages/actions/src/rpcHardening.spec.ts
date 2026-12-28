import { createZevmEngine } from '@tevm/node'
import { type Address, type Hex, pad, parseAbi, toHex } from 'viem'
import { describe, expect, it } from 'vitest'
import { findErc20BalanceSlot } from './findErc20BalanceSlot.js'
import type { RpcClient } from './TevmActions.js'
import { tevmCall } from './tevmCall.js'
import { tevmContract } from './tevmContract.js'
import { tevmSetAccount } from './tevmSetAccount.js'
import { tevmSimulate } from './tevmSimulate.js'

// Regressions for 1f8ea0b24, a809ad26c and 266283a08: backends that lack a method,
// omit a field, or wrap the JSON-RPC error a second time.

type Request = { method: string; params?: any }
type Handler = (request: Request) => unknown

const SENDER = '0x00000000000000000000000000000000000000a1' as Address
const TOKEN = '0x00000000000000000000000000000000000000b2' as Address
const HOLDER = '0x00000000000000000000000000000000000000c3' as Address
const HASH = pad('0x1234')
const word = (value: bigint | number) => toHex(value, { size: 32 })
const rpcError = (code: number, message = 'rpc failure') => Object.assign(new Error(message), { code })

const recorder = (handler: Handler) => {
	const requests: Request[] = []
	const client = {
		request: async (request: Request) => {
			requests.push(request)
			return handler(request)
		},
	}
	return {
		client: client as unknown as RpcClient,
		requests,
		count: (method: string) => requests.filter((r) => r.method === method).length,
	}
}

/** A node without eth_simulateV1, so tevmSimulate mines inside a snapshot. */
const snapshotNode = (overrides: Record<string, Handler> = {}) =>
	recorder((request) => {
		const override = overrides[request.method]
		if (override) return override(request)
		switch (request.method) {
			case 'eth_simulateV1':
				throw rpcError(-32601, 'Method not found')
			case 'eth_accounts':
				return [SENDER]
			case 'evm_snapshot':
				return '0x1'
			case 'evm_revert':
				return true
			case 'anvil_dropAllTransactions':
				return null
			case 'eth_call':
				return '0x'
			case 'eth_sendTransaction':
				return HASH
			case 'eth_getTransactionReceipt':
				return { status: '0x1', gasUsed: '0x5208', logs: [] }
			default:
				throw new Error(`unexpected ${request.method}`)
		}
	})

const threeCalls = Array.from({ length: 3 }, () => ({ from: SENDER, to: TOKEN }))

describe('snapshot simulation on partial RPC backends', () => {
	it('drops pending transactions inside the snapshot, before the first call', async () => {
		const node = snapshotNode()
		await tevmSimulate(node.client, { calls: threeCalls, trace: false })
		const methods = node.requests.map((r) => r.method)
		expect(node.count('anvil_dropAllTransactions')).toBe(1)
		expect(methods.indexOf('anvil_dropAllTransactions')).toBe(methods.indexOf('evm_snapshot') + 1)
		expect(methods.indexOf('anvil_dropAllTransactions')).toBeLessThan(methods.indexOf('eth_sendTransaction'))
		expect(methods.at(-1)).toBe('evm_revert')
	})

	it('continues when the node has no anvil_dropAllTransactions, however the error is wrapped', async () => {
		for (const error of [rpcError(-32601), Object.assign(new Error('wrapped'), { cause: rpcError(-32601) })]) {
			const node = snapshotNode({
				anvil_dropAllTransactions: () => {
					throw error
				},
			})
			const result = await tevmSimulate(node.client, { calls: threeCalls, trace: false })
			expect(result.success).toBe(true)
			expect(result.totalGasUsed).toBe(63_000n)
		}
	})

	it('reverts the snapshot and rethrows when dropping pending transactions fails', async () => {
		const failure = rpcError(-32000, 'pool is locked')
		const node = snapshotNode({
			anvil_dropAllTransactions: () => {
				throw failure
			},
		})
		await expect(tevmSimulate(node.client, { calls: threeCalls, trace: false })).rejects.toBe(failure)
		expect(node.count('eth_sendTransaction')).toBe(0)
		expect(node.count('evm_revert')).toBe(1)
	})

	it('probes a missing debug_traceCall once and keeps trying after any other trace error', async () => {
		for (const [code, traces] of [
			[-32601, 2],
			[-32000, 6],
		] as const) {
			const node = snapshotNode({
				debug_traceCall: () => {
					throw rpcError(code)
				},
			})
			const result = await tevmSimulate(node.client, { calls: threeCalls, trace: 'replay' })
			expect(result.success).toBe(true)
			expect(node.count('debug_traceCall')).toBe(traces)
		}
	})

	it('requests both tracers before either answers', async () => {
		const waiting: Array<() => void> = []
		const node = snapshotNode({
			debug_traceCall: () =>
				new Promise((resolve, reject) => {
					const timer = setTimeout(() => reject(new Error('the second tracer waited for the first')), 2_000)
					waiting.push(() => {
						clearTimeout(timer)
						resolve({ ok: true })
					})
					if (waiting.length === 2) for (const release of waiting) release()
				}),
		})
		const result = await tevmSimulate(node.client, { calls: threeCalls.slice(0, 1), trace: 'replay' })
		expect(result.calls[0]?.inspection).toMatchObject({ stateDiff: { ok: true }, callTrace: { ok: true } })
	})

	it('native engine: a pending transaction does not leak into the simulated calls and survives them', async () => {
		const engine = createZevmEngine()
		try {
			// Increments slot 0 and returns the new value.
			const code = '0x5f546001018060005560005260206000f3'
			await tevmSetAccount(engine, { address: TOKEN, deployedBytecode: code })
			await engine.request({ method: 'evm_setAutomine', params: [false] })
			const [from] = (await engine.request({ method: 'eth_accounts' })) as Address[]
			const pending = (await engine.request({
				method: 'eth_sendTransaction',
				params: [{ from: from as Address, to: TOKEN, gas: '0x186a0' }],
			})) as Hex
			const withoutV1 = {
				request: async (request: Request) => {
					if (request.method === 'eth_simulateV1') throw rpcError(-32601, 'Method not found')
					return engine.request(request as never)
				},
			}
			const calls = Array.from({ length: 2 }, () => ({ from: from as Address, to: TOKEN, gas: 100_000n }))
			const fallback = await tevmSimulate(withoutV1 as never, { calls, trace: false })
			const direct = await tevmSimulate(engine, { calls, trace: false })
			expect(fallback.calls.map((call) => call.returnData)).toEqual([word(1), word(2)])
			expect(fallback.calls.map((call) => call.returnData)).toEqual(direct.calls.map((call) => call.returnData))
			expect(await engine.request({ method: 'eth_getStorageAt', params: [TOKEN, word(0), 'latest'] })).toBe(word(0))
			await engine.request({ method: 'evm_mine' })
			expect(await engine.request({ method: 'eth_getTransactionReceipt', params: [pending] })).toMatchObject({
				status: '0x1',
			})
			expect(await engine.request({ method: 'eth_getStorageAt', params: [TOKEN, word(0), 'latest'] })).toBe(word(1))
		} finally {
			await engine.close()
		}
	})
})

const PROXY_SLOT = word(0xfacen)
const BALANCE_SLOT = word(0xbeefn)

/** A token whose balance sits in a slot only the access list reveals. */
const tokenNode = (options: { accessList?: unknown; overrideError?: () => unknown }) => {
	let stored: Hex = word(5)
	let saved = stored
	return recorder(({ method, params }) => {
		if (method === 'eth_createAccessList')
			return { accessList: options.accessList ?? [{ address: TOKEN, storageKeys: [BALANCE_SLOT] }] }
		if (method === 'eth_call') {
			const diff = params[2]?.[TOKEN]?.stateDiff as Record<Hex, Hex> | undefined
			if (diff === undefined) return stored
			if (options.overrideError) throw options.overrideError()
			// Replacing a proxy's implementation leaves nothing that answers balanceOf.
			if (diff[PROXY_SLOT] !== undefined) return '0x'
			return diff[BALANCE_SLOT] ?? stored
		}
		if (method === 'eth_getStorageAt') return params[1] === BALANCE_SLOT ? stored : word(0)
		if (method === 'anvil_setStorageAt') {
			if (params[1] === BALANCE_SLOT) stored = params[2]
			return true
		}
		if (method === 'evm_snapshot') {
			saved = stored
			return '0x1'
		}
		if (method === 'evm_revert') {
			stored = saved
			return true
		}
		throw new Error(`unexpected ${method}`)
	})
}

describe('ERC-20 balance slot discovery on partial RPC backends', () => {
	it('keeps the usable keys of an access list with malformed entries', async () => {
		const node = tokenNode({
			accessList: [null, {}, { address: null }, { address: TOKEN }, { address: TOKEN, storageKeys: [BALANCE_SLOT] }],
		})
		expect(await findErc20BalanceSlot(node.client, { erc20: TOKEN, address: HOLDER })).toBe(BALANCE_SLOT)
	})

	it('skips a key whose override leaves balanceOf with no output', async () => {
		const node = tokenNode({ accessList: [{ address: TOKEN, storageKeys: [PROXY_SLOT, BALANCE_SLOT] }] })
		expect(await findErc20BalanceSlot(node.client, { erc20: TOKEN, address: HOLDER })).toBe(BALANCE_SLOT)
	})

	it('falls back to a snapshot when the override rejection is inside a cause chain', async () => {
		for (const cause of [
			rpcError(-32601),
			rpcError(-32602),
			rpcError(-32004),
			new Error('state overrides are not supported'),
		]) {
			const node = tokenNode({
				overrideError: () =>
					Object.assign(new Error('request failed'), { code: -1, cause: Object.assign(new Error('rpc'), { cause }) }),
			})
			expect(await findErc20BalanceSlot(node.client, { erc20: TOKEN, address: HOLDER })).toBe(BALANCE_SLOT)
			expect(node.count('evm_snapshot')).toBe(1)
			expect(await node.client.request({ method: 'eth_getStorageAt', params: [TOKEN, BALANCE_SLOT, 'latest'] })).toBe(
				word(5),
			)
		}
	})

	it('rethrows an unrelated wrapped error without touching state', async () => {
		const failure = Object.assign(new Error('request failed'), { cause: rpcError(-32005, 'rate limited') })
		const node = tokenNode({ overrideError: () => failure })
		await expect(findErc20BalanceSlot(node.client, { erc20: TOKEN, address: HOLDER })).rejects.toBe(failure)
		expect(node.count('evm_snapshot') + node.count('anvil_setStorageAt')).toBe(0)
	})
})

describe('calls and account writes on partial RPC backends', () => {
	it('mines when the receipt is undefined and reports a transaction that stays pending', async () => {
		for (const missing of [null, undefined]) {
			let mined = false
			const lateReceipt = recorder(({ method }) => {
				if (method === 'evm_mine') mined = true
				if (method === 'eth_sendTransaction') return HASH
				return method === 'eth_getTransactionReceipt' && mined ? { status: '0x1' } : missing
			})
			const call = { from: SENDER, to: TOKEN, addToBlockchain: true }
			expect(await tevmCall(lateReceipt.client, call)).toEqual({
				rawData: '0x',
				txHash: HASH,
				receipt: { status: '0x1' },
			})
			expect(lateReceipt.count('evm_mine')).toBe(1)

			const stuck = recorder(({ method }) => (method === 'eth_sendTransaction' ? HASH : missing))
			await expect(tevmCall(stuck.client, call)).rejects.toMatchObject({
				message: `Transaction ${HASH} was not mined`,
				txHash: HASH,
			})
		}
	})

	it('simulates supplied runtime code without a contract address', async () => {
		const abi = parseAbi(['function answer() view returns (uint256)'])
		const engine = createZevmEngine()
		try {
			const result = await tevmContract(engine, { abi, functionName: 'answer', code: '0x602a60005260206000f3' })
			expect(result.data).toBe(42n)
			await expect(tevmContract(engine, { abi, functionName: 'answer' })).rejects.toThrow(
				'A contract address is required',
			)
		} finally {
			await engine.close()
		}
	})

	it('left-pads short storage words and leaves invalid ones for the node to reject', async () => {
		const node = recorder(() => true)
		const invalid = ['0x', '0xzz', `0x${'1'.repeat(65)}`, 'zz'] as Hex[]
		await tevmSetAccount(node.client, {
			address: TOKEN,
			storage: { '0x1': '0x2a', '0xABC': word(7), ...Object.fromEntries(invalid.map((slot) => [slot, slot])) },
		})
		expect(node.requests.map((r) => r.params.slice(1))).toEqual([
			[word(1), word(42)],
			[`0x${'ABC'.padStart(64, '0')}`, word(7)],
			...invalid.map((slot) => [slot, slot]),
		])
	})

	it('native engine: a short storage word lands in the slot it names', async () => {
		const engine = createZevmEngine()
		try {
			await tevmSetAccount(engine, { address: TOKEN, storage: { '0x1': '0x2a', '0xf00': '0x1' } })
			expect(await engine.request({ method: 'eth_getStorageAt', params: [TOKEN, word(1), 'latest'] })).toBe(word(42))
			expect(await engine.request({ method: 'eth_getStorageAt', params: [TOKEN, word(0xf00), 'latest'] })).toBe(word(1))
		} finally {
			await engine.close()
		}
	})
})
