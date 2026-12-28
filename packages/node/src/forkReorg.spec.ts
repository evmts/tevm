import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createZevmEngine } from './index.js'

const first = `0x${'11'.repeat(20)}`
const second = `0x${'22'.repeat(20)}`
const zero = `0x${'00'.repeat(32)}`
const original = `0x${'aa'.repeat(32)}`
const sibling = `0x${'bb'.repeat(32)}`
const height = '0x64'
// Each block holds 10 wei across the two accounts. Reading one account from each block adds up to 13.
const balances: Record<string, Record<string, string>> = {
	[original]: { [first]: '0x8', [second]: '0x2' },
	[sibling]: { [first]: '0x5', [second]: '0x5' },
}
let canonical = original

const header = (hash: string) => ({
	number: height,
	hash,
	parentHash: zero,
	sha3Uncles: zero,
	miner: `0x${'00'.repeat(20)}`,
	stateRoot: zero,
	transactionsRoot: zero,
	receiptsRoot: zero,
	logsBloom: `0x${'00'.repeat(256)}`,
	difficulty: '0x0',
	gasLimit: '0x1c9c380',
	gasUsed: '0x0',
	timestamp: '0x65000000',
	extraData: '0x',
	mixHash: zero,
	nonce: '0x0000000000000000',
	baseFeePerGas: '0x7',
	transactions: [],
	uncles: [],
})

// An upstream that keeps both blocks and answers a height or tag from the canonical one.
const answer = (method: string, params: unknown[]) => {
	if (method === 'eth_chainId') return '0x1'
	if (method === 'eth_blockNumber') return height
	if (method === 'eth_getBlockByNumber') return header(canonical)
	if (method === 'eth_getBlockByHash') return balances[params[0] as string] ? header(params[0] as string) : null
	if (method === 'eth_getProof') {
		const selector = params[2] as string | { blockHash: string }
		const block = typeof selector === 'object' ? selector.blockHash : canonical
		return {
			address: params[0],
			balance: balances[block]?.[params[0] as string] ?? '0x0',
			nonce: '0x0',
			codeHash: '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
			storageHash: '0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421',
			accountProof: [],
			storageProof: [],
		}
	}
	if (method === 'eth_getCode') return '0x'
	return undefined
}

let url = ''
const upstream = createServer(async (request, response) => {
	let body = ''
	for await (const chunk of request) body += chunk
	const { id, method, params = [] } = JSON.parse(body)
	const result = answer(method, params)
	response.setHeader('content-type', 'application/json')
	response.end(
		JSON.stringify({
			jsonrpc: '2.0',
			id,
			...(result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }),
		}),
	)
})

beforeAll(async () => {
	await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
	url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`
})
beforeEach(() => {
	canonical = original
})
afterAll(async () => {
	const closed = new Promise((resolve) => upstream.close(resolve))
	upstream.closeAllConnections()
	await closed
})

/** Read the first account, replace the upstream block, then read both in one raw batch. */
const totalAcrossReorg = async (fork: { blockHash?: string; blockNumber?: number }) => {
	const engine = createZevmEngine({ fork: { url, ...fork } })
	try {
		await engine.ready()
		expect(await engine.request({ method: 'eth_getBalance', params: [first, 'latest'] })).toBe('0x8')
		canonical = sibling
		const batch = [first, second].map((account, id) => ({
			jsonrpc: '2.0',
			id,
			method: 'eth_getBalance',
			params: [account, 'latest'],
		}))
		const replies = JSON.parse((await engine.rpc(JSON.stringify(batch)))!) as { id: number; result: string }[]
		expect(replies.map(({ id }) => id)).toEqual([0, 1])
		return replies.reduce((sum, { result }) => sum + BigInt(result), 0n)
	} finally {
		await engine.close()
	}
}

describe('balances read across an upstream reorg', () => {
	it('belong to one block when the fork is pinned by hash', async () => {
		expect(await totalAcrossReorg({ blockHash: original })).toBe(10n)
	})

	// The forking guide documents this limit. If ZEVM starts pinning these forks, update the guide with this test.
	it.each([{}, { blockNumber: 100 }])('can mix two blocks when the fork is %j', async (fork) => {
		expect(await totalAcrossReorg(fork)).toBe(13n)
	})
})
