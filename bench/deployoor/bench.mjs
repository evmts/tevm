import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, globSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { summarize } from '../stats.mjs'
import { capture, instrument, summarizeProfiles } from './profile.mjs'
import { replay } from './replay.mjs'

const { BENCH, CANDIDATE, WORKERS, RUNS, LEGACY, PROFILE, REPLAY_ONLY } = process.env
const read = (file) => readFileSync(file, 'utf8')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const emit = (type, item) => console.log(type, JSON.stringify(item))
const files = { edr: read(join(BENCH, 'edr.ts')) }
if (LEGACY === '1') files.legacy = read(join(BENCH, 'legacy.ts'))
const provider = 'provider.mjs'
const providerPath = join(CANDIDATE, provider)
assert.match(RUNS, /^[1-9][0-9]*$/)
assert.match(WORKERS, /^[1-9][0-9]*$/)
assert.equal(hash(files.edr), '1158930bc5ffdcc43a42d1d84d0dbc9a4c4ff38c4a81bb6a74051ce2e3768589')
const { createProvider } = await import(providerPath)
const engine = await createProvider({ chainId: 31337 })
try {
	const call = (method, ...params) => engine.request({ method, params })
	const accounts = await call('eth_accounts')
	assert(accounts.length >= 4)
	for (const address of accounts.slice(0, 4))
		assert.equal(BigInt(await call('eth_getBalance', address, 'latest')), 10000n * 10n ** 18n)
	assert.equal(await call('eth_chainId'), '0x7a69')
	const block = await call('eth_getBlockByNumber', 'latest', false)
	assert.equal(block.gasLimit, '0x1c9c380')
	assert.equal(block.baseFeePerGas, '0x3b9aca00')
	assert.equal(block.number, '0x0')
} finally {
	await engine.close()
}
{
	const original = files.edr
	const prefix = original.slice(
		original.indexOf('import {\n  createWalletClient'),
		original.indexOf('const contextReady ='),
	)
	const declaration = original.slice(
		original.indexOf('export const makeEvmClients'),
		original.indexOf('  const context = await contextReady;'),
	)
	const suffix = original.slice(original.indexOf('  const account = accounts[0]'))
	assert(prefix && declaration && suffix)
	// Keep the wallet, public client, chain, account derivation and transport options byte-for-byte.
	files.candidate =
		'import { createProvider } from ' +
		JSON.stringify(providerPath) +
		'\n' +
		prefix +
		declaration +
		'  const provider = await createProvider({chainId: CHAIN_ID, accounts, privateKeys: PREFUNDED_PRIVATE_KEYS, genesisBalance: GENESIS_BALANCE, blockGasLimit: BLOCK_GAS_LIMIT})\n' +
		'  const request = provider.request.bind(provider)\n' +
		suffix
	emit('candidate', { provider, sha256: hash(read(join(CANDIDATE, provider))) })
}
const packageDir = (key) => join(BENCH, key === 'legacy' ? key : 'edr', 'packages/deployoor')
const evmFiles = globSync('test/**/*.test.ts')
	.filter((path) => read(path).includes('evm-clients'))
	.sort()
emit('evmFiles', evmFiles)
const digests = new Map()
const rows = []
const rounded = (n) => Math.round(n * 100) / 100
function run(key, mode, iteration, profiling = false) {
	const recording = iteration === -2
	const cwd = packageDir(key)
	const file = join(cwd, 'test/evm-clients.ts')
	const id = recording ? 'capture' : [key, mode, profiling ? 'profile' : iteration].join('-')
	const out = join(BENCH, id)
	mkdirSync(out)
	const resultFile = join(out, 'tests.json')
	const helper = recording ? capture(files[key], out) : files[key]
	writeFileSync(file, profiling ? instrument(helper, key, out) : helper)
	const args = [
		'node_modules/vitest/vitest.mjs',
		'run',
		`--maxWorkers=${WORKERS}`,
		'--reporter=default',
		'--reporter=json',
		`--outputFile.json=${resultFile}`,
	]
	if (mode === 'evm') args.push(...evmFiles)
	if (mode === 'shared') args.push('--exclude=test/edr-parallel.test.ts')
	if (profiling) args.push('--execArgv=--cpu-prof', `--execArgv=--cpu-prof-dir=${out}`)
	console.log('running', id, 'workers', WORKERS)
	const started = performance.now()
	const child = spawnSync(process.execPath, args, {
		cwd,
		encoding: 'utf8',
		timeout: 180000,
		maxBuffer: 8 * 1024 * 1024,
	})
	const wallMs = rounded(performance.now() - started)
	const output = stripVTControlCharacters(child.stdout + child.stderr)
	if (child.status !== 0 || !existsSync(resultFile)) {
		console.error(output.slice(0, 8000), output.slice(-1600), child.error)
		throw Error(`Failed suite ${id} exited ${child.signal ?? child.status}`)
	}
	const data = JSON.parse(read(resultFile))
	assert(data.success && data.numPassedTests > 0 && data.numPassedTests === data.numTotalTests)
	const results = data.testResults.map((t) => ({
		file: relative(realpathSync(cwd), t.name),
		tests: t.assertionResults,
	}))
	const names = results.flatMap((t) => t.tests.map((test) => [t.file, test.fullName, test.status].join(' '))).sort()
	const digest = hash(names.join('\n'))
	const expected = {
		evm: [43, '9d8181f035fa973acaf18989791e675937807c0e175a9fc9662efe9c7a9b51b3'],
		full: [255, '7ce87772ceb64d9f57ea1f629ecef913793872c61d3e65f84465b50c54aca561'],
		shared: [254, 'ed508dbfb3bee8e68a98cd60ffc81f2718efd5f9d1c2607d0c01ad0aaf35f0b7'],
	}[mode]
	if (expected) assert.deepEqual([data.numPassedTests, digest], expected, 'Unexpected suite result')
	if (!digests.has(mode)) digests.set(mode, digest)
	assert.equal(digest, digests.get(mode), 'Test identifiers or outcomes changed')
	const durations = results
		.map(({ file, tests }) => ({
			file,
			pass: tests.length,
			ms: rounded(tests.reduce((n, test) => n + test.duration, 0)),
		}))
		.sort((a, b) => b.ms - a.ms)
	const durationLine = output.split('\n').find((line) => line.includes('Duration ')) ?? ''
	const phases = Object.fromEntries(
		Array.from(
			durationLine.matchAll(/(Duration|transform|setup|collect|import|tests|environment|prepare)\s+([\d.]+)(ms|s)/g),
			([, name, n, units]) => [name, Math.round(+n * (units === 's' ? 1000 : 1))],
		),
	)
	const evmOnly = durations.filter((f) => evmFiles.includes(f.file))
	const evmCases = evmOnly.reduce((a, f) => a + f.pass, 0)
	const evmAssertionsMs = rounded(evmOnly.reduce((a, f) => a + f.ms, 0))
	const row = {
		key,
		mode,
		iteration,
		profiling,
		evmCases,
		evmAssertionsMs,
		pass: data.numPassedTests,
		files: results.length,
		digest,
		wallMs,
		assertionMs: rounded(durations.reduce((n, file) => n + file.ms, 0)),
		phases,
	}
	emit('run', row)
	if (!iteration) {
		emit('mix', durations)
		console.log('Vitest', durationLine)
	}
	if (profiling) summarizeProfiles(out, key)
	else if (iteration > 0) rows.push(row)
}
function stats(values) {
	return Object.fromEntries(Object.entries(summarize(values)).map(([k, v]) => [k, rounded(v)]))
}
function compare(mode, keys) {
	for (let iteration = 0; iteration <= Number(RUNS); iteration++) {
		for (const key of iteration % 2 ? keys.toReversed() : keys) run(key, mode, iteration)
	}
	for (const key of keys) {
		const samples = rows.filter((r) => r.mode === mode && r.key === key)
		if (!samples.length) continue
		emit('summary', {
			mode,
			key,
			n: samples.length,
			wallMs: stats(samples.map((x) => x.wallMs)),
			assertionMs: stats(samples.map((x) => x.assertionMs)),
			evmAssertionsMs: stats(samples.map((x) => x.evmAssertionsMs)),
			testsMs: stats(samples.map((x) => x.phases.tests)),
			durationMs: stats(samples.map((x) => x.phases.Duration)),
		})
	}
}
if (REPLAY_ONLY !== '1') {
	if (files.legacy) compare('shared', ['edr', 'legacy'])
	if (process.env.EVM_ONLY !== '1') compare('full', ['edr', 'candidate'])
	compare('evm', ['edr', 'candidate'])
}
if (PROFILE === '1') {
	for (const key of Object.keys(files)) run(key, key === 'legacy' ? 'shared' : 'evm', -1, true)
}
if (PROFILE === '1' || REPLAY_ONLY === '1') {
	run('edr', 'evm', -2)
	await replay({
		source: files.edr,
		dir: packageDir('edr'),
		out: join(BENCH, 'capture'),
		createProvider,
		rounds: Math.max(21, Number(RUNS)),
	})
}
