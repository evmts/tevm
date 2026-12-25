/** The same failing call as a developer sees it today, with the best current-stack report, and explained. */
import { decodedTrace, today } from './src/baselines.js'
import { explainRevert, formatExplanation } from './src/explainRevert.js'
import { compile, openChain, scenarioSource } from './test/chain.js'
import { build } from './test/scenarios.js'

const chain = await openChain()
const { guard, contracts } = await build(chain, compile(scenarioSource()))
const wanted = process.argv[2] ?? 'swallowed'
for (const { name, call } of guard.filter((c) => c.name.includes(wanted))) {
	console.log(`=== ${name}\n\n[A] today\n${await today(chain.client, call)}`)
	console.log(`\n[B] decoded reason and call path\n${await decodedTrace(chain.client, call, { contracts })}`)
	console.log(
		`\n[C] explained\n${formatExplanation(await explainRevert(chain.client, call, { contracts, allowSnapshot: true }))}\n`,
	)
}
process.exit(0)
