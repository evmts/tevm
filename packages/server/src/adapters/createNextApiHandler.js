import { createHttpHandler } from '../createHttpHandler.js'

/**
 * Creates a Next.js API handler for a Tevm JSON-RPC server.
 * Disable Next's built-in body parser (`export const config = { api: { bodyParser: false } }`)
 * to preserve raw JSON-RPC `-32700` parse errors and streaming `maxBodySize` enforcement.
 * @param {import('../Client.js').Client} client
 * @param {Parameters<typeof createHttpHandler>[1]} [options] HTTP handler options.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 * @example
 * ```typescript
 * import { createNextApiHandler } from 'tevm/server'
 * import { createMemoryClient } from 'tevm'
 *
 * const tevm = createMemoryClient()
 * export const config = { api: { bodyParser: false } }
 * export default createNextApiHandler(tevm)
 * ```
 */
export const createNextApiHandler = (client, options) => {
	const handler = createHttpHandler(client, options)
	return async (req, res) => {
		return handler(req, res)
	}
}
