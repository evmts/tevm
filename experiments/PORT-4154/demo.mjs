import { createWorld, holder, seedHolders } from './fixtures/createWorld.mjs'
import { createLiveReads } from './src/createLiveReads.js'

const world = await createWorld()
await seedHolders(world, 1000)
const { token, vault } = world
const reads = Array.from({ length: 1000 }, (_, i) => vault.read.assetsOf(holder(i)))
reads.push(token.read.balanceOf(holder(7)))
const live = createLiveReads({ client: world.client, reads, multicallAddress: world.multicallAddress })
await live.warm()
console.log('watching', reads.length, 'reads over', live.stats().inputs, 'inputs')

const step = async (label, action) => {
	if (action) await world.write(action)
	else await world.rpc('evm_mine')
	const before = live.stats().executed
	const start = performance.now()
	const changes = await live.refresh()
	console.log(
		`${label}: ${changes.length} changed, ${live.stats().executed - before} run, ${(performance.now() - start).toFixed(1)} ms`,
	)
}
await step('empty block')
await step('mint to holder 7', token.write.mint(holder(7), 1n))
await step('seed holder 7 (moves the shared total)', vault.write.seed(holder(7), 1n))
await world.node.tevmClose()
