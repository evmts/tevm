import { createZevmEngine, type ZevmEngine } from '@tevm/node'
import { type Address, concat, getAddress, getContractAddress, type Hex, toHex } from 'viem'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RpcClient } from './index.js'
import { tevmSimulate } from './index.js'

const recipient = getAddress('0x00000000000000000000000000000000000beef1')
const ledger = getAddress('0x00000000000000000000000000000000000a11ce')
const probe = getAddress('0x00000000000000000000000000000000000c0de1')
const word = (value: bigint) => toHex(value, { size: 32 })

/** Runtime returning `BALANCE(target)`. */
const balanceOf = (target: Address): Hex => concat(['0x73', target, '0x315f5260205ff3'])

/**
 * Runtime taking `(uint256 amount, bool fail)`. It always adds `amount` to slot 0 and logs
 * `Transfer(caller, this, sum)` first, then returns the sum or ends with `failure`.
 */
const ledgerRuntime = (failure: Hex): Hex =>
	concat([
		'0x5f355f5401805f555f52', // sum = slot[0] + amount; slot[0] = sum; memory[0] = sum
		'0x30337fddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef60205fa3', // Transfer
		'0x602035603b57', // if (fail) goto 0x3b
		'0x60205ff3', // return sum
		'0x5b', // 0x3b
		failure,
	])

let engine: ZevmEngine
let owner: Address
let other: Address
beforeEach(async () => {
	engine = createZevmEngine({ mining: { auto: false } })
	const accounts = (await engine.request({ method: 'eth_accounts' })) as [Address, Address]
	owner = getAddress(accounts[0])
	other = getAddress(accounts[1])
})
afterEach(async () => {
	await engine.close()
})

const withoutSimulateV1 = (): RpcClient => ({
	request: (request) =>
		request.method === 'eth_simulateV1'
			? Promise.reject(Object.assign(new Error('Method not found'), { code: -32601 }))
			: engine.request(request),
})
const balance = async (address: Address) =>
	BigInt((await engine.request({ method: 'eth_getBalance', params: [address, 'latest'] })) as Hex)
const liveState = async () => ({
	block: await engine.request({ method: 'eth_blockNumber' }),
	latestNonce: await engine.request({ method: 'eth_getTransactionCount', params: [owner, 'latest'] }),
	pendingNonce: await engine.request({ method: 'eth_getTransactionCount', params: [owner, 'pending'] }),
	txpool: await engine.request({ method: 'txpool_content' }),
	slot: await engine.request({ method: 'eth_getStorageAt', params: [ledger, word(0n), 'latest'] }),
	balances: await Promise.all([owner, recipient, ledger].map(balance)),
})
const queueTransfers = async () => [
	await engine.request({ method: 'eth_sendTransaction', params: [{ from: owner, to: recipient, value: '0x7' }] }),
	await engine.request({ method: 'eth_sendTransaction', params: [{ from: other, to: recipient, value: '0x5' }] }),
]
/** Mine one block and prove that exactly the queued 7 + 5 wei transfers land in it. */
const expectQueueMines = async (hashes: Awaited<ReturnType<typeof queueTransfers>>) => {
	await engine.request({ method: 'anvil_mine', params: ['0x1'] })
	for (const hash of hashes)
		expect(await engine.request({ method: 'eth_getTransactionReceipt', params: [hash!] })).toMatchObject({
			transactionHash: hash,
			status: '0x1',
			blockNumber: '0x1',
		})
	expect(await balance(recipient)).toBe(12n)
}

describe.each([
	['eth_simulateV1', () => engine as RpcClient],
	['snapshot fallback', withoutSimulateV1],
])('tevmSimulate isolation via %s', (_name, client) => {
	it('neither executes nor discards transactions queued on the node', async () => {
		const queued = await queueTransfers()
		const before = await liveState()
		expect([before.latestNonce, before.pendingNonce]).toEqual(['0x0', '0x1'])

		const result = await tevmSimulate(client(), {
			calls: [
				{ from: owner, to: recipient, value: 3n },
				{ from: owner, to: probe },
			],
			stateOverride: { [probe]: { code: balanceOf(recipient) } },
			trace: false,
		})

		expect(result.success).toBe(true)
		// Only the simulated 3 wei is visible, not the queued 7 or 5.
		expect(result.calls[1]!.returnData).toBe(word(3n))
		expect(await liveState()).toEqual(before)
		await expectQueueMines(queued)
	})

	it.each([
		['a revert', '0x60205ffd', word(115n)],
		['an invalid opcode halt', '0xfe', '0x'],
	] as const)('rolls back only the failing call after %s', async (_failure, failure, errorData) => {
		await engine.request({ method: 'anvil_setCode', params: [ledger, ledgerRuntime(failure)] })
		await engine.request({ method: 'anvil_setStorageAt', params: [ledger, word(0n), word(10n)] })
		const before = await liveState()
		const add = (amount: bigint, fail: boolean, value: bigint) => ({
			from: owner,
			to: ledger,
			data: concat([word(amount), word(fail ? 1n : 0n)]),
			value,
			gas: 100_000n,
		})

		const result = await tevmSimulate(client(), {
			calls: [add(5n, false, 4n), add(100n, true, 9n), add(2n, false, 1n), { from: owner, to: probe }],
			stateOverride: { [probe]: { code: balanceOf(ledger) } },
			trace: false,
		})

		expect(result.success).toBe(false)
		expect(result.calls.map((call) => call.success)).toEqual([true, false, true, true])
		// The failing call ran on top of the first one: 10 + 5 + 100.
		expect(result.calls[1]!.error!.data).toBe(errorData)
		expect(result.calls[1]!.logs).toEqual([])
		// Its 100 never reaches the next call, while the first call's 5 does: 10 + 5, then 15 + 2.
		expect([result.calls[0]!.returnData, result.calls[2]!.returnData]).toEqual([word(15n), word(17n)])
		// Its 9 wei was refunded: 4 + 1.
		expect(result.calls[3]!.returnData).toBe(word(5n))
		// Grouped by type: backends may order a call's native transfer before or after its logs.
		expect(result.assetChanges).toHaveLength(4)
		expect(result.assetChanges.filter(({ type }) => type === 'native')).toEqual([
			{ type: 'native', from: owner, to: ledger, amount: 4n },
			{ type: 'native', from: owner, to: ledger, amount: 1n },
		])
		expect(result.assetChanges.filter(({ type }) => type === 'erc20')).toEqual([
			{ type: 'erc20', token: ledger, from: owner, to: ledger, amount: 15n },
			{ type: 'erc20', token: ledger, from: owner, to: ledger, amount: 17n },
		])
		expect(await liveState()).toEqual(before)
	})

	it('advances the sender nonce so a bundle can call the contract it creates', async () => {
		const before = await liveState()
		const created = getContractAddress({ from: owner, nonce: 1n })
		const runtime = '0x602a5f5260205ff3' // return 42
		const initcode = concat(['0x67', runtime, '0x5f5260086018f3']) // return the 8-byte runtime

		const result = await tevmSimulate(client(), {
			calls: [
				{ from: owner, to: recipient, value: 1n },
				{ from: owner, data: initcode },
				{ from: owner, to: created },
			],
			trace: false,
		})

		expect(result.calls.map((call) => call.success)).toEqual([true, true, true])
		expect(result.calls[1]!.returnData).toBe(runtime)
		expect(result.calls[2]!.returnData).toBe(word(42n))
		expect(await engine.request({ method: 'eth_getCode', params: [created, 'latest'] })).toBe('0x')
		expect(await liveState()).toEqual(before)
	})
})

it('restores queued transactions when the snapshot fallback aborts mid-bundle', async () => {
	const queued = await queueTransfers()
	const before = await liveState()
	const failure = Object.assign(new Error('invalid params'), { code: -32602 })
	const fallback = withoutSimulateV1()
	let simulatedBalance: bigint | undefined
	const client: RpcClient = {
		request: async (request) => {
			const [call] = (request.params ?? []) as [{ to?: Address }?]
			if (request.method !== 'eth_call' || call?.to !== probe) return fallback.request(request)
			simulatedBalance = await balance(recipient)
			throw failure
		},
	}

	await expect(
		tevmSimulate(client, {
			calls: [
				{ from: owner, to: recipient, value: 3n },
				{ from: owner, to: probe },
			],
			trace: false,
		}),
	).rejects.toBe(failure)

	// The abort happened after the first call was mined inside the snapshot.
	expect(simulatedBalance).toBe(3n)
	expect(await liveState()).toEqual(before)
	await expectQueueMines(queued)
})
