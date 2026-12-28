import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createMcpServer } from './createMcpServer.js'

/**
 * Starts the Tevm MCP server over standard input and output.
 *
 * @param {import('./createSessionManager.js').SessionManagerOptions & {allowedProjectRoots?: readonly string[], tools?: 'all' | 'replay'}} [options] - Session
 *   lifetime, capacity, fork URL policy, directories that tools may use (default `[process.cwd()]`), and the tools to offer.
 * @returns {Promise<import('@modelcontextprotocol/sdk/server/index.js').Server>} The connected MCP server handle.
 *
 * @example
 * ```js
 * import { startMcpServer } from '@tevm/mcp'
 *
 * const server = await startMcpServer()
 * await server.close()
 * ```
 */
export const startMcpServer = async (options = {}) => {
	const server = createMcpServer(options)
	await server.connect(new StdioServerTransport())
	return server
}
