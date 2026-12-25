// Original vs candidates on identical fork state. Usage: node bench.mjs [--rtt 50] [--jitter 20] [--rounds 3] [--json file]
import { writeFileSync } from 'node:fs'
import { openers, startUpstream, tasks } from './harness/setup.mjs'

const flag = (name, fallback) => {
	const at = process.argv.indexOf(`--${name}`)
	return at < 0 ? fallback : process.argv[at + 1]
}
const rtt = Number(flag('rtt', 50))
const jitter = Number(flag('jitter', 20))
const rounds = Number(flag('rounds', 3))
const only = flag('tasks', '').split(',').filter(Boolean)
const kinds = flag('engines', 'original-native,original-wasm,access-list,speculative,hybrid').split(',')
const warmCalls = Number(flag('warm', 300))

const up = await startUpstream()
const open = openers(up)
const all = tasks(up)
const names = only.length ? only : Object.keys(all)
const samples = {}
const expected = {}
let mismatches = 0

const measure = async (kind, name, conditions, extra) => {
	await up.control(conditions)
	const begun = performance.now()
	const engine = await open[kind](extra)
	const outcome = JSON.stringify(await all[name](engine).catch((e) => ({ thrown: e.message })))
	const ms = performance.now() - begun
	const { http, calls, bytesOut } = await up.control(conditions)
	const profile = engine.backend?.profile()
	const wasted = engine.backend?.stats().wastedKeys ?? 0
	await engine.close()
	return { ms, http, calls, bytesOut, wasted, outcome, profile }
}
const median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1]
const rows = []
const report = (label, list) => {
	const row = {
		...label,
		medianMs: Math.round(median(list.map((s) => s.ms))),
		minMs: Math.round(Math.min(...list.map((s) => s.ms))),
		maxMs: Math.round(Math.max(...list.map((s) => s.ms))),
		trips: list[0].http,
		rpcCalls: list[0].calls,
		kib: Math.round(list[0].bytesOut / 1024),
		wastedKeys: list[0].wasted,
	}
	rows.push(row)
	console.log(JSON.stringify(row))
}

console.log(JSON.stringify({ rtt, jitter, rounds, node: process.version, engine: '@evmts/zevm 0.2.0' }))
for (const name of names) {
	for (let round = 0; round < rounds; round++) {
		// Rotate the order so a change in machine load spreads over every engine.
		for (let i = 0; i < kinds.length; i++) {
			const kind = kinds[(i + round) % kinds.length]
			const sample = await measure(kind, name, { rtt, jitter })
			expected[name] ??= sample.outcome
			if (sample.outcome !== expected[name]) {
				mismatches++
				console.log(`MISMATCH ${kind} ${name} ${sample.outcome.slice(0, 200)}`)
			}
			samples[`${kind}|${name}`] ??= []
			samples[`${kind}|${name}`].push(sample)
		}
	}
	for (const kind of kinds) report({ task: name, engine: kind }, samples[`${kind}|${name}`])
}

if (names.includes('portfolio')) {
	const { profile } = samples['hybrid|portfolio'][0]
	const replay = []
	for (let i = 0; i < rounds; i++) replay.push(await measure('hybrid', 'portfolio', { rtt, jitter }, { warm: profile }))
	mismatches += replay.filter((s) => s.outcome !== expected.portfolio).length
	report({ task: 'portfolio, recorded profile', engine: 'hybrid' }, replay)

	// Cost once everything is loaded: this must not regress.
	for (const kind of ['original-wasm', 'hybrid', 'original-wasm', 'hybrid']) {
		await up.control()
		const engine = await open[kind]()
		await all.portfolio(engine)
		const times = []
		for (let i = 0; i < warmCalls; i++) {
			const begun = performance.now()
			await all.portfolio(engine)
			times.push(performance.now() - begun)
		}
		await engine.close()
		console.log(
			JSON.stringify({ task: 'portfolio, warm repeat', engine: kind, medianMs: Number(median(times).toFixed(3)) }),
		)
	}
}

// An upstream that answers 503 to every third request. No engine is told to expect it.
for (const kind of kinds) {
	await up.control({ rtt: 5, failEvery: 3 })
	const engine = await open[kind]()
	const outcome = JSON.stringify(await all['swap-simulate'](engine).catch((e) => ({ thrown: e.message })))
	const retries = engine.backend?.stats().retries ?? 0
	const { http } = await up.control()
	await engine.close()
	const clean = expected['swap-simulate'] ?? (await measure('original-wasm', 'swap-simulate', {})).outcome
	const correct = outcome === clean
	console.log(
		JSON.stringify({
			task: 'swap-simulate, every 3rd request 503',
			engine: kind,
			trips: http,
			retries,
			correct,
			...(correct ? {} : { got: outcome.slice(0, 400) }),
		}),
	)
}
console.log(JSON.stringify({ mismatches }))
if (flag('json')) writeFileSync(flag('json'), JSON.stringify({ rtt, jitter, rounds, rows, mismatches }, null, '\t'))
up.stop()
process.exitCode = mismatches ? 1 : 0
