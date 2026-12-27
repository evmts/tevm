import { createHttpHandler } from '../createHttpHandler.js'

/**
 * Creates express middleware for a Tevm JSON-RPC server.
 * Mount without `express.json()` on the RPC route so raw JSON-RPC `-32700` parse errors and
 * body-size limits are preserved end to end.
 * @param {import('../Client.js').Client} client
 * @param {Parameters<typeof createHttpHandler>[1]} [options] HTTP handler options.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next?: (error?: unknown) => void) => Promise<void>}
 * @example
 * ```typescript
 * import express from 'express'
 * import { createExpressMiddleware } from 'tevm/server'
 * import { createMemoryClient } from 'tevm'
 *
 * const tevm = createMemoryClient()
 *
 * const app = express()
 * app.post('/rpc', createExpressMiddleware(tevm))
 * app.listen(8080, () => console.log('listening on 8080'))
 * ```
 *
 * After creating an express server it can be interacted with using any JSON-RPC client
 * including viem, ethers or `@tevm/http-client`:
 * ```typescript
 * import { createHttpClient } from 'tevm/http-client'
 *
 * const client = createHttpClient({ url: 'http://localhost:8080/rpc' })
 * const blockNumber = await client.getBlockNumber()
 * const chainId = await client.getChainId()
 * ```
 */
export function createExpressMiddleware(client, options) {
	const handler = createHttpHandler(client, options)
	return async (req, res) => {
		return handler(req, res)
	}
}
