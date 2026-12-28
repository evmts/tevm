import { agentTools } from './agentTools.js'
import { compileSolidity } from './compileSolidity.js'
import { contractTools } from './contractTools.js'
import { createReplayStore } from './replay/createReplayStore.js'
import { replayTools } from './replay/replayTools.js'
import { stateTools } from './stateTools.js'
import { toJsonValue } from './toJsonValue.js'
import { toolSchemas } from './toolSchemas.js'

/**
 * @typedef {ReturnType<typeof import('./createSessionManager.js').createSessionManager>} Sessions
 * @typedef {{allowedProjectRoots?: readonly string[], forkPolicy?: {allowPrivateForkUrls: boolean, allowedForkHosts?: ReadonlySet<string>}}} ToolOptions
 */

/** @type {Record<string, (args: never, sessions: Sessions, options: ToolOptions) => Promise<unknown>>} */
const sessionTools = {
	evm_create_session: async (_args, sessions) => toJsonValue(await sessions.createLocal()),
	evm_fork_chain: async (
		/** @type {{url: string, blockNumber?: string, chain: 'auto' | 'mainnet' | 'optimism' | 'base'}} */ args,
		sessions,
	) => toJsonValue(await sessions.createFork(args)),
	evm_close_session: async (/** @type {{session: string}} */ args, sessions) => ({
		closed: await sessions.close(args.session),
	}),
	evm_compile_solidity: async (/** @type {import('./compileSolidity.js').CompileInput} */ args, _sessions, options) =>
		toJsonValue(compileSolidity(args, options)),
}

/** One replay store per server, so replay IDs do not cross servers in the same process. */
/** @type {WeakMap<Sessions, ReturnType<typeof createReplayStore>>} */
const stores = new WeakMap()

/** @param {Sessions} sessions */
const replaysFor = (sessions) => {
	const store = stores.get(sessions) ?? createReplayStore()
	stores.set(sessions, store)
	return store
}

/** @type {Record<string, (args: never, sessions: Sessions, options: ToolOptions) => Promise<unknown>>} */
const replayHandlers = Object.fromEntries(
	Object.entries(replayTools).map(([name, handler]) => [
		name,
		(args, sessions, options) => handler(args, sessions, { ...options, replays: replaysFor(sessions) }),
	]),
)

/** @type {Record<string, (args: never, sessions: Sessions, options: ToolOptions) => Promise<unknown>>} */
const handlers = { ...sessionTools, ...contractTools, ...stateTools, ...agentTools, ...replayHandlers }

/**
 * Executes one validated Tevm MCP tool against an isolated session manager.
 *
 * @param {string} name - MCP tool name.
 * @param {unknown} input - Untrusted MCP tool arguments.
 * @param {Sessions} sessions - Session manager.
 * @param {ToolOptions} [options] - Server policy. `allowedProjectRoots` bounds `projectRoot` and defaults to `[process.cwd()]`.
 * @returns {Promise<unknown>} A JSON-safe tool result.
 *
 * @example
 * ```js
 * import { createSessionManager, executeTool } from '@tevm/mcp'
 *
 * const sessions = createSessionManager()
 * const result = await executeTool('evm_create_session', {}, sessions)
 * console.log(result.handle)
 * ```
 */
export const executeTool = async (name, input, sessions, options = {}) => {
	const schema = Object.hasOwn(toolSchemas, name) ? toolSchemas[name] : undefined
	if (!schema) throw new Error(`Unknown tool: ${name}`)
	const args = schema.parse(input ?? {})
	const handler = Object.hasOwn(handlers, name) ? handlers[name] : undefined
	if (!handler) throw new Error(`Tool is declared but has no implementation: ${name}`)
	return handler(/** @type {never} */ (args), sessions, options)
}
