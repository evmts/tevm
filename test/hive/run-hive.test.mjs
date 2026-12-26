import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

test('Hive records a failing Engine API response and exits unsuccessfully', async (t) => {
	const artifacts = await mkdtemp(join(tmpdir(), 'tevm-hive-error-'))
	t.after(() => rm(artifacts, { recursive: true, force: true }))
	const server = createServer(async (req, res) => {
		let body = ''
		for await (const chunk of req) body += chunk
		const { id, method } = JSON.parse(body)
		const reply =
			method === 'engine_exchangeCapabilities'
				? { error: { code: -32601, message: 'Method not found' } }
				: { result: '0x1' }
		res.end(JSON.stringify({ jsonrpc: '2.0', id, ...reply }))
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

test('the default runtime directory produces fresh reports while retained examples stay intact', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-hive-reports-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const harness = join(root, 'test/hive')
	await mkdir(join(harness, 'examples'), { recursive: true })
	for (const name of ['run-hive.sh', 'smoke.mjs']) {
		await copyFile(new URL(name, import.meta.url), join(harness, name))
	}
	const alias = join(root, 'alias')
	await symlink(join(root, 'test'), alias, 'dir')
	const example = join(harness, 'examples/tevm-hive-smoke.json')
	await writeFile(example, 'retained')
	let invalid = false
	const server = createServer(async (req, res) => {
		let body = ''
		for await (const chunk of req) body += chunk
		const { id, method } = JSON.parse(body)
		const result = method === 'engine_exchangeCapabilities' ? [] : invalid ? null : '0x1'
		res.end(JSON.stringify({ jsonrpc: '2.0', id, result }))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	t.after(() => new Promise((resolve) => server.close(resolve)))
	const run = () => promisify(execFile)('bash', [join(alias, 'hive', 'run-hive.sh')], {
		env: { PATH: process.env.PATH, START_LOCAL_TEVM: 'false', TEVM_RPC_URL: `http://127.0.0.1:${server.address().port}` },
	})
	const artifacts = join(harness, 'artifacts')
	const report = async () => JSON.parse(await readFile(join(artifacts, 'tevm-hive-smoke.json'), 'utf8'))
	await run()
	assert.equal((await report()).ok, true)
	invalid = true
	await assert.rejects(run(), { code: 1 })
	assert.equal((await report()).ok, false)
	await rm(artifacts, { recursive: true })
	assert.equal(await readFile(example, 'utf8'), 'retained')
})
