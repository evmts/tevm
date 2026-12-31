/** Cost of one explanation as the failing call gets longer, up to the engine's trace budget. */
import { encodeFunctionData } from 'viem'
import { explainRevert } from '../src/explainRevert.js'
import { compile, openChain, scenarioSource } from './chain.js'
import { build } from './scenarios.js'

const chain = await openChain()
const c = compile(scenarioSource())
const { desk, user, contracts } = await build(chain, c)
for (const rounds of [1, 10, 50, 100, 200, 400, 800, 1600]) {
	const call = {
		to: desk,
		from: user,
		data: encodeFunctionData({ abi: c.Desk.abi, functionName: 'burnThen', args: [BigInt(rounds), 1n] }),
	}
	const runs = []
	let last
	for (let i = 0; i < 9; i++) {
		last = await explainRevert(chain.client, call, { contracts })
		runs.push(last.stats.ms)
	}
	runs.sort((a, b) => a - b)
	const t = performance.now()
	await chain.client.tevmCall(call).catch(() => {})
	console.log(
		JSON.stringify({
			rounds,
			steps: last.stats.steps,
			status: last.status,
			replays: last.stats.replays,
			p50ms: +runs[4].toFixed(1),
			maxms: +runs[8].toFixed(1),
			bareCallMs: +(performance.now() - t).toFixed(2),
			rssMb: process.memoryUsage().rss >> 20,
		}),
	)
}
process.exit(0)
