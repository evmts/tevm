import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkRpc, smokeReport } from './smoke.mjs'

const endpoint = 'http://example.invalid'
const reply =
	(result, status = 200) =>
	async () =>
		Response.json({ jsonrpc: '2.0', id: 1, result }, { status })

test('the Hive entry point runs both checks without import.meta.main', () => {
	const entry = join(import.meta.dirname, 'smoke.mjs')
	// Import with the CLI argv on newer Node too, where a direct launch sets import.meta.main.
	for (const args of [[], ['--input-type=module', '--eval', 'await import(process.argv[1])']]) {
		const run = (...flags) =>
			spawnSync(process.execPath, [...args, entry, ...flags], {
				encoding: 'utf8',
				env: { TEVM_RPC_URL: 'invalid-url' },
			})
		assert.equal(run('--ready').status, 1)
		const smoke = run()
		assert.equal(smoke.status, 1)
		const report = JSON.parse(smoke.stdout)
		assert.equal(report.ok, false)
		assert.equal(report.checks.length, 4)
	}
})

test('readiness requires a successful HTTP response and a nonempty client version', async () => {
	for (const [fetchRpc, expected] of [
		[reply('client', 503), false],
		[reply(null), false],
		[reply('  '), false],
		[reply(123), false],
		[reply('client'), true],
	]) {
		const check = await checkRpc(endpoint, 'web3_clientVersion', fetchRpc)
		assert.equal(check.ok, expected)
	}
})

test('rejects invalid results and JSON-RPC envelopes', async () => {
	for (const method of ['eth_chainId', 'eth_blockNumber']) {
		for (const value of [null, '0x', '0x01', 1, '1', '0xg']) {
			assert.equal((await checkRpc(endpoint, method, reply(value))).ok, false)
		}
	}
	for (const value of [null, {}, [false], ['']]) {
		assert.equal((await checkRpc(endpoint, 'engine_exchangeCapabilities', reply(value))).ok, false)
	}
	for (const extra of [{ id: 2 }, { jsonrpc: '1.0' }, { error: { code: -32601 } }]) {
		const fetchRpc = async () => Response.json({ jsonrpc: '2.0', id: 1, result: '0x1', ...extra })
		assert.equal((await checkRpc(endpoint, 'eth_chainId', fetchRpc)).ok, false)
	}
})

test('accepts canonical smoke responses and sends the engine parameter list', async () => {
	const data = {
		web3_clientVersion: 'TEVM/2',
		eth_chainId: '0x384',
		eth_blockNumber: '0x0',
		engine_exchangeCapabilities: ['engine_newPayloadV3'],
	}
	const report = await smokeReport(endpoint, async (_, options) => {
		const { method, params } = JSON.parse(options.body)
		assert.deepEqual(params, method === 'engine_exchangeCapabilities' ? [[]] : [])
		return reply(data[method])()
	})
	assert.equal(report.ok, true)
	assert.deepEqual(
		report.checks.map((item) => item.method),
		Object.keys(data),
	)
})

test('a hanging request is aborted within its deadline', { timeout: 1000 }, async () => {
	const hanging = (_, { signal }) =>
		new Promise((_, reject) => {
			signal.addEventListener('abort', () => reject(signal.reason), { once: true })
		})
	const result = await checkRpc(endpoint, 'web3_clientVersion', hanging, 10)
	assert.equal(result.ok, false)
	assert.match(result.response, /timeout|timed out/i)
})
