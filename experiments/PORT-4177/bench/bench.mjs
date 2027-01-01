// Compare today's client, expert batching and flights on identical inputs. Everything is loopback.
import { startServer } from './startServer.mjs'
import { addresses, batched, Coin, deployPools, flights, today } from './workloads.mjs'

const SAMPLES = Number(process.env.SAMPLES ?? 7)
const DELAYS = [0, 20, 100]
const plain = await startServer('plain')
const extended = await startServer('flight')
const arms = { today: [plain, today], batched: [plain, batched], flight: [extended, flights] }
const accounts = await today(plain.direct).client.request({ method: 'eth_accounts' })
const users = accounts.slice(0, 8)
const show = (value) => JSON.stringify(value, (_, item) => (typeof item === 'bigint' ? String(item) : item))
const median = (values) => values.sort((a, b) => a - b)[values.length >> 1]

const tasks = {
	'setup: 2 deploys, 24 writes, 2 reads': { run: (arm) => arm.setup(users) },
	'route: 20 dependent quote+swap hops': {
		prepare: (server) => deployPools(server.direct, users[0], 20),
		run: (arm, pools) => arm.route(users[0], pools),
	},
	'control: 100 independent balance reads': { run: (arm) => arm.balances(addresses(100)) },
}
try {
	console.log(
		'| task | RTT ms | arm | median ms | max ms | HTTP posts | bytes up | bytes down |\n|---|--:|---|--:|--:|--:|--:|--:|',
	)
	for (const [task, { prepare, run }] of Object.entries(tasks)) {
		for (const delay of DELAYS) {
			const answers = new Set()
			for (const [name, [server, create]] of Object.entries(arms)) {
				const times = []
				let stats
				// One discarded warm-up, then every sample uses a new client, so a flight pays its handshake.
				for (let sample = -1; sample < (delay === 100 && name === 'today' ? 3 : SAMPLES); sample++) {
					const input = await prepare?.(server)
					await server.network({ delay })
					const start = performance.now()
					const answer = await run(create(server.url), input)
					if (sample >= 0) times.push(performance.now() - start)
					stats = await server.network({ delay: 0 })
					answers.add(show(answer))
				}
				const worst = Math.max(...times)
				console.log(
					`| ${task} | ${delay} | ${name} (n=${times.length}) | ${median(times).toFixed(1)} | ${worst.toFixed(1)} | ${stats.posts} | ${stats.received} | ${stats.sent} |`,
				)
			}
			if (answers.size !== 1) throw new Error(`Arms disagree on ${task}: ${[...answers]}`)
		}
	}

	console.log('\n100 mints of 1 coin; every 5th request and every 7th response is lost:\n')
	console.log('| arm | reported success | reported failure | coins actually minted |\n|---|--:|--:|--:|')
	const { createPublicClient, encodeFunctionData, http } = await import('viem')
	for (const [name, server] of [
		['today (retryCount 0)', plain],
		['viem retryCount 5', plain],
		['flight', extended],
	]) {
		const direct = today(server.direct).client
		const from = users[0]
		const coin = (await direct.tevm.deploy({ from, ...Coin })).createdAddress
		const data = encodeFunctionData({ abi: Coin.abi, functionName: 'mint', args: [from, 1n] })
		const transaction = { from, to: coin, data }
		const viem = createPublicClient({
			transport: http(server.url, { retryCount: name.startsWith('viem') ? 5 : 0, retryDelay: 1 }),
		})
		const { flight } = flights(server.url)
		await server.network({ loseRequestEvery: 5, loseResponseEvery: 7 })
		let succeeded = 0
		let failed = 0
		for (let index = 0; index < 100; index++) {
			const work =
				name === 'flight'
					? flight((f) => f.send(transaction).get('status'))
					: viem.request({ method: 'eth_sendTransaction', params: [transaction] })
			await work.then(
				() => succeeded++,
				() => failed++,
			)
		}
		await server.network({ loseRequestEvery: 0, loseResponseEvery: 0 })
		const minted = (await direct.tevm.contract({ to: coin, abi: Coin.abi, functionName: 'totalSupply' })).data
		console.log(`| ${name} | ${succeeded} | ${failed} | ${minted} |`)
	}
} finally {
	plain.stop()
	extended.stop()
}
