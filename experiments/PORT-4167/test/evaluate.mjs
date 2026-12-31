/** Scores A (today), B (decoded reason + call path) and C (this experiment) on identical calls. */
import { decodedTrace, today } from '../src/baselines.js'
import { explainRevert, formatExplanation } from '../src/explainRevert.js'
import { compile, openChain, scenarioSource } from './chain.js'
import { buildHeldOut } from './heldout.js'
import { buildRandom } from './random.js'
import { buildRealWorld } from './realworld.js'
import { build } from './scenarios.js'
import { checkRemedies, scoreText } from './score.js'

const flags = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')))
const options = JSON.parse(flags.solc ?? '{}')
const suites = {
	scenarios: async (chain) => {
		const s = await build(chain, compile(scenarioSource(), options))
		return { ...s, cases: s.guard }
	},
	realworld: (chain) => buildRealWorld(chain, options),
	heldout: (chain) => buildHeldOut(chain, options),
	random: (chain) => buildRandom(chain, Number(flags.seed ?? 1), Number(flags.count ?? 100), options, flags.shapes),
}
const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]
for (const suite of (flags.suite ?? 'scenarios,realworld,heldout,random').split(',')) {
	const chain = await openChain()
	const { cases, contracts: known } = await suites[suite](chain)
	const contracts = flags.names === 'no' ? {} : known
	const fingerprint = async () =>
		JSON.stringify([
			await chain.request('eth_getBlockByNumber', ['latest', false]),
			...(await Promise.all(Object.keys(known).map((a) => chain.request('eth_getBalance', [a, 'latest'])))),
		])
	const total = {
		cases: cases.length,
		A: { located: 0, facts: 0, ms: [] },
		B: { located: 0, facts: 0, ms: [] },
		C: { located: 0, facts: 0, ms: [] },
		planted: 0,
		plantedOf: 0,
		remedies: 0,
		sound: 0,
		tight: 0,
		stateChanged: 0,
	}
	const misses = []
	for (const item of cases) {
		const before = await fingerprint()
		const timed = async (key, fn) => {
			const t = performance.now()
			const out = await fn()
			total[key].ms.push(performance.now() - t)
			return out
		}
		const reports = {
			A: await timed('A', () => today(chain.client, item.call)),
			B: await timed('B', () => decodedTrace(chain.client, item.call, { contracts })),
		}
		const e = await timed('C', () =>
			explainRevert(chain.client, item.call, { contracts, allowSnapshot: flags.snapshot !== 'no' }),
		)
		reports.C = e && formatExplanation(e)
		if ((await fingerprint()) !== before) total.stateChanged++
		for (const key of 'ABC') {
			const s = scoreText(reports[key], item, contracts)
			total[key].located += s.located
			total[key].facts += s.facts
			if (key === 'C' && !(s.located && s.facts))
				misses.push(`${item.name}: ${JSON.stringify(s)} ${e?.status} ${e?.note ?? ''}`)
		}
		const r = await checkRemedies(chain, item.call, e)
		total.remedies += r.total
		total.sound += r.sound
		total.tight += r.tight
		if (r.bad.length) misses.push(`${item.name}: ${r.bad.join('; ')}`)
		if (item.remedy && flags.names !== 'no') {
			total.plantedOf++
			const hit = e?.remedies.some((all) =>
				all.some(
					(x) =>
						x.input.includes(item.remedy[0]) &&
						(item.remedy[1] === undefined || x.passes.toLowerCase() === item.remedy[1].toLowerCase()),
				),
			)
			hit ? total.planted++ : misses.push(`${item.name}: expected remedy ${item.remedy.join(' = ')} not offered`)
		}
	}
	for (const key of 'ABC')
		total[key].ms = {
			p50: +pct(total[key].ms, 0.5).toFixed(2),
			p95: +pct(total[key].ms, 0.95).toFixed(2),
			max: +Math.max(...total[key].ms).toFixed(2),
		}
	console.log(
		JSON.stringify({
			suite,
			...(suite === 'random' ? { seed: flags.seed ?? '1', shapes: flags.shapes ?? 'first' } : {}),
			...options,
			names: flags.names ?? 'yes',
			...total,
		}),
	)
	for (const miss of misses) console.log(`  miss ${miss.slice(0, 330)}`)
}
process.exit(0)
