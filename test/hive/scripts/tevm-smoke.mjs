import { once } from 'node:events'
import { createMemoryClient } from '../../../packages/memory-client/dist/index.js'
import { createServer } from '../../../packages/server/dist/index.js'

// Engine methods are for the local Hive fixture only. Keep the CLI's defaults
// intact and never expose this unauthenticated test endpoint beyond loopback.
const client = createMemoryClient({
	chainId: Number(process.env.TEVM_HIVE_CHAIN_ID || 900),
	allowEngineMethods: true,
	...(process.env.TEVM_HIVE_FORK_URL && { fork: { url: process.env.TEVM_HIVE_FORK_URL } }),
})
try {
	await client.tevmReady()
	const server = createServer(client)
	const stop = () => {
		server.close()
		server.closeAllConnections()
	}
	process.once('SIGINT', stop)
	process.once('SIGTERM', stop)
	server.listen(Number(process.env.TEVM_HIVE_PORT || 8545), '127.0.0.1')
	await once(server, 'close')
} finally {
	await client.tevmClose()
}
