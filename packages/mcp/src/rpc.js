/**
 * @typedef {import('@tevm/memory-client').MemoryClient['transport']['tevm']['request']} EngineRequestFn
 * @typedef {NonNullable<Parameters<EngineRequestFn>[0]['params']>} RpcParams JSON-encodable positional parameters.
 */

/**
 * Sends one JSON-RPC request to a session's native engine.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {string} method - JSON-RPC method name.
 * @param {RpcParams} [params] - JSON-encodable positional parameters.
 * @returns {Promise<unknown>} The raw JSON-RPC result.
 *
 * @example
 * ```js
 * import { rpc } from './rpc.js'
 *
 * const snapshotId = await rpc(client, 'evm_snapshot')
 * ```
 */
export const rpc = (client, method, params = []) => client.transport.tevm.request({ method, params })
