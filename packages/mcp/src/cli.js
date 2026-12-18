#!/usr/bin/env node

import { startMcpServer } from './startMcpServer.js'

startMcpServer()
	.then((server) => {
		let shuttingDown = false
		const shutdown = () => {
			if (shuttingDown) return
			shuttingDown = true
			void server.close().finally(() => process.exit(0))
		}
		process.once('SIGINT', shutdown)
		process.once('SIGTERM', shutdown)
	})
	.catch((error) => {
		console.error(error)
		process.exitCode = 1
	})
