import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

for (const [name, reply] of [
	['a missing Engine method', { error: { code: -32601, message: 'Method not found' } }],
	['a scalar capability result', { result: '0x1' }],
	['a non-string capability', { result: ['engine_getPayloadV1', false] }],
]) {
	test(`Hive rejects ${name} and records the failure`, async (t) => {
		const artifacts = await mkdtemp(join(tmpdir(), 'tevm-hive-error-'))
		t.after(() => rm(artifacts, { recursive: true, force: true }))
		const server = createServer(async (req, res) => {
			let body = ''
			for await (const chunk of req) body += chunk
			const { id, method } = JSON.parse(body)
			res.end(
				JSON.stringify({
					jsonrpc: '2.0',
					id,
					...(method === 'engine_exchangeCapabilities' ? reply : { result: '0x1' }),
				}),
			)
		})
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		t.after(() => new Promise((resolve) => server.close(resolve)))
		await assert.rejects(
			promisify(execFile)('bash', [fileURLToPath(new URL('run-hive.sh', import.meta.url))], {
				env: {
					...process.env,
					HIVE_SUITE: 'smoke',
					HIVE_ARTIFACT_DIR: artifacts,
					START_LOCAL_TEVM: 'false',
					TEVM_RPC_URL: `http://127.0.0.1:${server.address().port}`,
				},
			}),
			{ code: 1 },
		)
		const result = JSON.parse(await readFile(join(artifacts, 'tevm-hive-smoke.json'), 'utf8'))
		assert.equal(result.ok, false)
		const log = await readFile(join(artifacts, 'tevm-hive-smoke.log'), 'utf8')
		assert.match(log, /"method":"engine_exchangeCapabilities","ok":false/)
	})
}

test('local smoke serves the ordinary RPC methods and Engine capabilities, then releases the port', async (t) => {
	const artifacts = await mkdtemp(join(tmpdir(), 'tevm-hive-local-'))
	t.after(() => rm(artifacts, { recursive: true, force: true }))
	const probe = createServer()
	probe.listen(0, '127.0.0.1')
	await once(probe, 'listening')
	const { port } = probe.address()
	await new Promise((resolve) => probe.close(resolve))

	await promisify(execFile)('bash', [fileURLToPath(new URL('run-hive.sh', import.meta.url))], {
		env: {
			...process.env,
			HIVE_SUITE: 'smoke',
			HIVE_ARTIFACT_DIR: artifacts,
			START_LOCAL_TEVM: 'true',
			TEVM_HIVE_PREFLIGHT: 'false',
			TEVM_HIVE_HOST: '127.0.0.1',
			TEVM_HIVE_PORT: String(port),
			TEVM_HIVE_CHAIN_ID: '900',
			TEVM_HIVE_FORK_URL: '',
			TEVM_CLIENT_CMD: '',
			TEVM_RPC_URL: `http://127.0.0.1:${port}`,
		},
	})
	const { checks } = JSON.parse(await readFile(join(artifacts, 'tevm-hive-smoke.json'), 'utf8'))
	assert.deepEqual(
		checks.map(({ method }) => method),
		['web3_clientVersion', 'eth_chainId', 'eth_blockNumber', 'engine_exchangeCapabilities'],
	)
	const [version, chainId, block, capabilities] = checks.map(({ response }) => JSON.parse(response).result)
	assert.match(version, /zevm/i)
	assert.equal(chainId, '0x384')
	assert.equal(block, '0x0')
	assert.ok(Array.isArray(capabilities) && capabilities.every((method) => typeof method === 'string'))
	probe.listen(port, '127.0.0.1')
	await once(probe, 'listening')
	await new Promise((resolve) => probe.close(resolve))
})
