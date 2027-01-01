// A trader approves, swaps and re-quotes on a chain 150 ms away, all before anything is mined.
import { formatUnits } from 'viem'
import { account, E18, startMarket } from './fixtures/setup.mjs'

const market = await startMarket()
const { speculation } = market.client()
const amount = 25_000n * E18
const flow = [market.approve(), market.swap(amount)].map((call) => ({ ...call, from: account.address }))
const show = (value) => formatUnits(value, 18).slice(0, 12)
const timed = async (label, work) => {
	const start = performance.now()
	const value = await work()
	console.log(`${(performance.now() - start).toFixed(1).padStart(8)} ms  ${label(value)}`)
	return value
}
await market.oracle('x_latency', [150])

await timed(
	() => 'cold sync',
	() => speculation.sync([...flow, market.balance(market.b)]),
)
await speculation.watch(market.balance(market.b), ({ value, speculative, blockNumber }) =>
	console.log(
		`             balance B = ${show(value)} (${speculative ? 'predicted on' : 'confirmed at'} block ${blockNumber})`,
	),
)
await speculation
	.write(market.swap(amount))
	.catch((error) => console.log(`             swap refused before signing: ${error.message}`))
const approve = await timed(
	() => 'approve predicted',
	() => speculation.write(market.approve()),
)
const swap = await timed(
	({ prediction }) => `swap predicted, ${prediction.logs.length} transfers`,
	() => speculation.write(market.swap(amount)),
)
for (const size of [1n, 10n, 100n])
	await timed(
		(out) => `next ${size} A buys ${show(out)} B, after the unmined swap`,
		() => speculation.read(market.quote(size * E18)),
	)
await Promise.all([approve.hash, swap.hash])
await market.mine()
await timed(
	() => 'new block applied',
	() => speculation.sync(),
)
console.log(`             prediction matched the receipt: ${(await swap.settled).matched}`)
await speculation.close()
market.stop()
