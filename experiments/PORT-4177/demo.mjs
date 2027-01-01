// Deploy a coin and a vault, fund it, and read it back in one HTTP request.
import { startServer } from './bench/startServer.mjs'
import { flights, today } from './bench/workloads.mjs'

const server = await startServer('flight')
try {
	const users = (await today(server.direct).client.request({ method: 'eth_accounts' })).slice(0, 2)
	const client = flights(server.url)
	await client.flight(() => null)
	await server.network({ delay: 100 })
	const start = performance.now()
	console.log(await client.setup(users), `${(performance.now() - start).toFixed(0)} ms at 100 ms RTT`)
	console.log(await server.network())
} finally {
	server.stop()
}
