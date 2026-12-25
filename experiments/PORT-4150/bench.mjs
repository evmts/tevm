// Side-by-side comparison. From the repository root, with workspace packages installed and built:
//   node --test experiments/PORT-4150/chainRules.test.mjs
//   node experiments/PORT-4150/bench.mjs
import { createZevmEngine } from '../../packages/node/src/index.js'
import { forkChain, httpRequest, readFingerprint } from './chainRules.mjs'
import { startUpstream } from './startUpstream.mjs'
import { CHAINS } from './upstream.mjs'
import { runWorkload, WORKLOAD } from './workload.mjs'

const RUNS = Number(process.env.RUNS ?? 15)
// Reads one upstream account, which every useful fork call does. The fork itself is lazy.
const FIRST_CALL = { to: `0x${'be'.repeat(20)}`, data: '0x' }
const upstream = await startUpstream()
const url = (/** @type {string} */ name, delay = 0) => `${upstream.url}/${name}/${delay}`

/**
 * Best improvement on the current design: fork data kept next to each chain definition. Every entry
 * is correct except the two cases a table cannot cover: `berlin` stands for a private or unlisted
 * chain, and `upgraded` activated Osaka after the table was published.
 */
const TABLE = /** @type {Record<number, string>} */ (
	Object.fromEntries(
		Object.entries(CHAINS)
			.filter(([name]) => name !== 'berlin')
			.flatMap(([, { chainId, hardfork }]) => (hardfork === undefined ? [] : [[chainId, hardfork]])),
	)
)
const APPROACHES = {
	today: async (/** @type {string} */ url, /** @type {number} */ chainId) =>
		createZevmEngine({ chainId, fork: { url } }),
	table: async (/** @type {string} */ url, /** @type {number} */ chainId) => {
		const hardfork = TABLE[chainId]
		return createZevmEngine({ chainId, ...(hardfork === undefined ? {} : { hardfork }), fork: { url } })
	},
	fingerprint: async (/** @type {string} */ url) => (await forkChain(createZevmEngine, { url })).engine,
}

try {
	console.log(
		`agreement with upstream on ${WORKLOAD.length} tasks (${WORKLOAD.filter((t) => t.probed).length} use a probed opcode or precompile)`,
	)
	const totals = /** @type {Record<string, number>} */ ({})
	const wrong = /** @type {Record<string, Set<string>>} */ ({})
	const rows = []
	for (const [name, { chainId }] of Object.entries(CHAINS)) {
		const truth = await runWorkload(httpRequest(url(name)))
		const row = /** @type {Record<string, unknown>} */ ({ chain: name })
		for (const [approach, open] of Object.entries(APPROACHES)) {
			const engine = await open(url(name), chainId)
			const local = await runWorkload(engine.request)
			await engine.close()
			const misses = WORKLOAD.filter((_, i) => local[i] !== truth[i])
			row[approach] = `${truth.length - misses.length}/${truth.length}`
			totals[approach] = (totals[approach] ?? 0) + truth.length - misses.length
			wrong[approach] ??= new Set()
			for (const miss of misses) wrong[approach].add(miss.name)
		}
		rows.push(row)
	}
	console.table(rows)
	const cases = rows.length * WORKLOAD.length
	for (const [approach, total] of Object.entries(totals))
		console.log(
			`${approach}: ${total}/${cases}; tasks ever wrong: ${[...(wrong[approach] ?? [])].join(', ') || 'none'}`,
		)

	console.log(`\ntime from URL to the first eth_call result on the fork, ms, ${RUNS} runs (median [min..max])`)
	const chainId = CHAINS.prague.chainId
	const time = async (/** @type {() => Promise<any>} */ run) => {
		const samples = []
		for (let i = 0; i < RUNS + 2; i++) {
			const start = performance.now()
			const engine = await run()
			await engine?.request({ method: 'eth_call', params: [FIRST_CALL, 'latest'] })
			samples.push(performance.now() - start)
			await engine?.close()
		}
		const sorted = samples.slice(2).sort((a, b) => a - b)
		return `${sorted[RUNS >> 1]?.toFixed(1)} [${sorted[0]?.toFixed(1)}..${sorted.at(-1)?.toFixed(1)}]`
	}
	const timing = []
	for (const delay of [0, 50, 150]) {
		const row = /** @type {Record<string, unknown>} */ ({ 'upstream delay': delay })
		for (const [approach, open] of Object.entries(APPROACHES))
			row[approach] = await time(() => open(url('prague', delay), chainId))
		row['probe only'] = await time(() => readFingerprint(httpRequest(url('prague', delay))).then(() => undefined))
		timing.push(row)
	}
	console.table(timing)

	console.log('\nupstream requests per fork and first call')
	for (const [approach, open] of Object.entries(APPROACHES)) {
		const count = async () => (await (await fetch(`${upstream.url}/counts`)).json()).prague
		const start = await count()
		await (await open(url('prague'), chainId)).request({ method: 'eth_call', params: [FIRST_CALL, 'latest'] })
		console.log(`${approach}: ${(await count()) - start}`)
	}
} finally {
	upstream.stop()
}
process.exit(0)
