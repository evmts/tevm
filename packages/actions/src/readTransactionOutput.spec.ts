import { createZevmEngine } from '@tevm/node'
import { type Hex, parseAbi, toHex } from 'viem'
import { expect, it } from 'vitest'
import { tevmCall, tevmContract, tevmDeploy, tevmSetAccount } from './index.js'

const address = '0x0000000000000000000000000000000000000123'
const abi = parseAbi(['function claim() returns (bool)', 'function ping()'])
// Return storage slot 0, then set it to 1. The first call returns false and every later call returns true.
const claimOnce = '0x600054600160005560005260206000f3'
const word = (value: bigint) => toHex(value, { size: 32 })

it('returns the false a mined transaction returned, not the answer of a later call', async () => {
	const engine = createZevmEngine()
	try {
		await tevmSetAccount(engine, { address, deployedBytecode: claimOnce })
		const first = await tevmContract(engine, { address, abi, functionName: 'claim', addToBlockchain: true })
		expect(first.receipt).toMatchObject({ status: '0x1' })
		expect(first.data).toBe(false)
		expect(first.rawData).toBe(word(0n))
		// A call repeated against the new state would have reported true.
		expect((await tevmContract(engine, { address, abi, functionName: 'claim' })).data).toBe(true)
		const height = await engine.request({ method: 'eth_blockNumber' })
		const second = await tevmContract(engine, { address, abi, functionName: 'claim', addToBlockchain: true })
		expect(second.data).toBe(true)
		// Reading the output commits nothing of its own.
		expect(BigInt((await engine.request({ method: 'eth_blockNumber' })) as string)).toBe(BigInt(height as string) + 1n)
	} finally {
		await engine.close()
	}
})

it('reads the output at the position of the transaction inside its block', async () => {
	const engine = createZevmEngine({ mining: { auto: false } })
	try {
		await tevmSetAccount(engine, { address, deployedBytecode: claimOnce })
		const queued = await tevmContract(engine, { address, abi, functionName: 'claim', addToMempool: true })
		expect(queued).toEqual({ rawData: '0x', txHash: queued.txHash })
		const mined = await tevmContract(engine, { address, abi, functionName: 'claim', addToBlockchain: true })
		const receipts = await Promise.all(
			[queued.txHash!, mined.txHash!].map(
				async (hash) =>
					(await engine.request({ method: 'eth_getTransactionReceipt', params: [hash] })) as { blockNumber: Hex },
			),
		)
		expect(receipts[0]!.blockNumber).toBe(receipts[1]!.blockNumber)
		// The queued transaction ran first in the same block and took the only claim.
		expect(mined.data).toBe(true)
	} finally {
		await engine.close()
	}
})

it('keeps a committed transaction when its output does not match the ABI', async () => {
	const engine = createZevmEngine()
	try {
		// STOP returns no bytes, so there is no boolean to decode.
		await tevmSetAccount(engine, { address, deployedBytecode: '0x00' })
		const empty = await tevmContract(engine, { address, abi, functionName: 'claim', addToBlockchain: true })
		expect(empty).toMatchObject({ rawData: '0x', receipt: { status: '0x1' } })
		expect(empty.txHash).toMatch(/^0x[0-9a-f]{64}$/)
		expect('data' in empty).toBe(false)
		// One byte is too short for a boolean. The bytes stay readable.
		await tevmSetAccount(engine, { address, deployedBytecode: '0x60ab60005360016000f3' })
		const short = await tevmContract(engine, { address, abi, functionName: 'claim', addToBlockchain: true })
		expect(short).toMatchObject({ rawData: '0xab', receipt: { status: '0x1' } })
		expect('data' in short).toBe(false)
		await tevmSetAccount(engine, { address, deployedBytecode: '0x00' })
		const ping = await tevmContract(engine, { address, abi, functionName: 'ping', addToBlockchain: true })
		expect(ping).toMatchObject({ rawData: '0x', receipt: { status: '0x1' } })
		expect(ping.data).toBeUndefined()
	} finally {
		await engine.close()
	}
})

const hash = `0x${'ab'.repeat(32)}`
const minedClient = (trace: () => unknown) => {
	const requests: unknown[] = []
	return {
		requests,
		request: async ({ method, params }: { method: string; params?: unknown }) => {
			requests.push({ method, params })
			if (method === 'eth_sendTransaction') return hash
			if (method === 'eth_getTransactionReceipt') return { status: '0x1' }
			return trace() as never
		},
	}
}

it('asks only for the top call of the submitted transaction', async () => {
	const client = minedClient(() => ({ type: 'CALL', output: word(0n) }))
	const result = await tevmContract(client, {
		address,
		from: address,
		abi,
		functionName: 'claim',
		addToBlockchain: true,
	})
	expect(result).toEqual({ rawData: word(0n), txHash: hash, receipt: { status: '0x1' }, data: false })
	expect(client.requests.at(-1)).toEqual({
		method: 'debug_traceTransaction',
		params: [hash, { tracer: 'callTracer', tracerConfig: { onlyTopCall: true } }],
	})
	expect(JSON.parse(JSON.stringify(client.requests))).toEqual(client.requests)
})

it.each([
	[
		'the backend has no tracer',
		() => {
			throw Object.assign(new Error('Method not found'), { code: -32601 })
		},
	],
	['the trace is null', () => null],
	['the trace is a list', () => []],
	['the trace names no output', () => ({ type: 'CALL' })],
	['the output is not hex data', () => ({ output: '0xabc' })],
])('leaves the function result unknown when %s', async (_, trace) => {
	const result = await tevmContract(minedClient(trace), {
		address,
		from: address,
		abi,
		functionName: 'claim',
		addToBlockchain: true,
	})
	expect(result).toEqual({ rawData: '0x', txHash: hash, receipt: { status: '0x1' } })
})

it('traces nothing for a raw call, a deployment or a pending transaction', async () => {
	const client = minedClient(() => {
		throw new Error('unexpected trace')
	})
	await tevmCall(client, { to: address, from: address, addToBlockchain: true })
	await tevmDeploy(client, { from: address, bytecode: '0x00', addToBlockchain: true })
	await tevmContract(client, { address, from: address, abi, functionName: 'claim', addToMempool: true })
	expect(client.requests).not.toContainEqual(expect.objectContaining({ method: 'debug_traceTransaction' }))
})
