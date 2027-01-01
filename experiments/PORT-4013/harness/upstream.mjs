// Deterministic archive-node stand-in: a real ZEVM node holding the workload
// contracts, served over HTTP from its own process with injected round-trip time.
import { createServer } from 'node:http'
import { NativeNode } from '@evmts/zevm'
import { encodeDeployData, encodeFunctionData } from 'viem'
import { compile } from './compile.mjs'

const node = new NativeNode()
const artifacts = await compile()
const rpc = (method, params = []) => {
	const r = JSON.parse(node.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })))
	if (r.error) throw new Error(`${method}: ${r.error.message} ${r.error.data ?? ''}`)
	return r.result
}
const [admin, user] = rpc('eth_accounts')
const send = (tx) => {
	const hash = rpc('eth_sendTransaction', [{ from: admin, gas: '0xe00000', ...tx }])
	const receipt = rpc('eth_getTransactionReceipt', [hash])
	if (receipt?.status !== '0x1') throw new Error(`setup transaction failed: ${JSON.stringify(receipt)}`)
	return receipt
}
const deploy = (name, args = []) => {
	const { abi, bytecode } = artifacts[name]
	return send({ data: encodeDeployData({ abi, bytecode, args }) }).contractAddress
}
const write = (name, to, functionName, args) =>
	send({ to, data: encodeFunctionData({ abi: artifacts[name].abi, functionName, args }) })

const TOKENS = 40
const logic = deploy('TokenLogic')
const oracle = deploy('Oracle')
const portfolio = deploy('Portfolio', [oracle])
const tokens = []
for (let i = 0; i < TOKENS; i++) {
	const token = deploy('Proxy', [logic])
	// Every fourth token is not held, so the oracle/decimals branch is not taken.
	write('TokenLogic', token, 'seed', [user, i % 4 === 3 ? 0n : 10n ** 9n * BigInt(i + 1), 6])
	write('Oracle', oracle, 'set', [token, BigInt(1000 + i)])
	write('Portfolio', portfolio, 'add', [token])
	tokens.push(token)
}
const router = deploy('Router')
for (let i = 0; i < 4; i++) {
	const pool = deploy('BinPool', [tokens[i * 4], tokens[i * 4 + 4], 100n, 40n, 10n ** 8n])
	write('TokenLogic', tokens[i * 4 + 4], 'seed', [pool, 10n ** 12n, 6])
	write('Router', router, 'add', [pool])
}
const chain = deploy('Chain', [40n])
const fork = deploy('Fork')
const compute = deploy('Compute')
rpc('evm_mine')
const blockNumber = Number(rpc('eth_blockNumber'))

const stats = { http: 0, calls: 0, bytesOut: 0, methods: {} }
const config = { rtt: 0, jitter: 0, batch: true, proof: true, accessList: true, failEvery: 0 }
let tick = 0
const answer = (call) => {
	stats.calls++
	stats.methods[call.method] = (stats.methods[call.method] ?? 0) + 1
	if (
		(!config.proof && call.method === 'eth_getProof') ||
		(!config.accessList && call.method === 'eth_createAccessList')
	)
		return JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: -32601, message: 'method not found' } })
	return node.rpc(JSON.stringify(call))
}
const server = createServer(async (req, res) => {
	const headers = {
		'content-type': 'application/json',
		'access-control-allow-origin': '*',
		'access-control-allow-headers': '*',
		'access-control-max-age': '600',
	}
	if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
	let body = ''
	for await (const chunk of req) body += chunk
	const parsed = JSON.parse(body)
	if (req.url === '/control') {
		const before = structuredClone(stats)
		Object.assign(config, parsed)
		Object.assign(stats, { http: 0, calls: 0, bytesOut: 0, methods: {} })
		return res.writeHead(200, headers).end(JSON.stringify(before))
	}
	stats.http++
	const n = ++tick
	// Deterministic jitter: a fixed low-discrepancy sequence, not Math.random.
	const wait = config.rtt + config.jitter * ((n * 0.6180339887) % 1)
	if (wait > 0) await new Promise((r) => setTimeout(r, wait))
	if (config.failEvery && n % config.failEvery === 0) return res.writeHead(503, headers).end('busy')
	if (Array.isArray(parsed) && !config.batch) return res.writeHead(400, headers).end('batch disabled')
	const out = Array.isArray(parsed) ? `[${parsed.map(answer).join(',')}]` : answer(parsed)
	stats.bytesOut += out.length
	res.writeHead(200, headers).end(out)
})
server.keepAliveTimeout = 60_000
server.listen(0, '127.0.0.1', () =>
	process.send({
		url: `http://127.0.0.1:${server.address().port}/`,
		blockNumber,
		chainId: Number(rpc('eth_chainId')),
		addresses: { admin, user, logic, oracle, portfolio, router, chain, fork, compute, tokens },
		abis: Object.fromEntries(Object.entries(artifacts).map(([k, v]) => [k, v.abi])),
		localAgent: artifacts.LocalAgent.bytecode,
	}),
)
process.on('disconnect', () => process.exit(0))
