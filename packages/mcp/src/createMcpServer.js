import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import manifest from '../package.json' with { type: 'json' }
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'
import { toJsonValue } from './toJsonValue.js'
import { toolDefinitions } from './toolDefinitions.js'

/**
 * Creates the Tevm MCP protocol server and its isolated session store.
 *
 * @param {import('./createSessionManager.js').SessionManagerOptions & {allowedProjectRoots?: readonly string[]}} [options] - Session
 *   lifetime, capacity, fork URL policy, and directories `evm_compile_solidity` may read as `projectRoot` (default `[process.cwd()]`).
 * @returns {Server} An unconnected MCP server.
 *
 * @example
 * ```js
 * import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
 * import { createMcpServer } from '@tevm/mcp'
 *
 * const server = createMcpServer()
 * await server.connect(new StdioServerTransport())
 * ```
 */
export const createMcpServer = (options = {}) => {
	const { allowedProjectRoots = [process.cwd()], ...sessionOptions } = options
	const sessions = createSessionManager(sessionOptions)
	const server = new Server(
		{ name: 'tevm-mcp', version: manifest.version },
		{
			capabilities: { tools: {} },
			instructions:
				'Create or fork a session first, then pass its handle to every EVM tool. Sessions are isolated and expire after 30 idle minutes by default.',
		},
	)
	server.onclose = () => sessions.closeAll().catch((error) => server.onerror?.(error))
	server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolDefinitions }))
	server.setRequestHandler(CallToolRequestSchema, async (request) => {
		try {
			const result = await executeTool(request.params.name, request.params.arguments, sessions, {
				allowedProjectRoots,
			})
			const normalized = toJsonValue(result)
			const structuredContent = /** @type {Record<string, unknown>} */ (
				normalized && typeof normalized === 'object' && !Array.isArray(normalized) ? normalized : { result: normalized }
			)
			return {
				content: [{ type: 'text', text: JSON.stringify(normalized) }],
				structuredContent,
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			return {
				isError: true,
				content: [{ type: 'text', text: message }],
			}
		}
	})
	return server
}
