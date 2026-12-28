import { tevmViemExtension } from '@tevm/viem'
import { createPublicClient, http } from 'viem'

/**
 * Create a remote client for a native TEVM HTTP JSON-RPC server.
 * Block number reads default to a fresh request so they reflect completed mining and state changes.
 * @param {{url: string; name?: string}} options HTTP endpoint URL and optional client name (defaults to `TEVM HTTP`).
 * @returns {ReturnType<typeof createPublicClient> & ReturnType<ReturnType<typeof tevmViemExtension>>} A viem public client extended with TEVM RPC helpers.
 * @example
 * ```typescript
 * import { createHttpClient } from '@tevm/http-client'
 *
 * const client = createHttpClient({ url: 'http://127.0.0.1:8545' })
 * const blockNumber = await client.getBlockNumber()
 * ```
 */
export function createHttpClient({ url, name = 'TEVM HTTP' }) {
	return createPublicClient({ name, cacheTime: 0, transport: http(url, { retryCount: 0 }) }).extend(tevmViemExtension())
}
