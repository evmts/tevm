import { tevmViemExtension } from '@tevm/viem'
import { createPublicClient, http } from 'viem'

/**
 * Create a remote client for a native TEVM HTTP JSON-RPC server.
 * `cacheTime` is `0`, as in `createMemoryClient`, because `tevm.mine()` advances the remote height faster
 * than viem's default block-number cache expires.
 * @param {{url: string; name?: string}} options Connection options with the target HTTP endpoint URL.
 * @returns {ReturnType<typeof createPublicClient> & ReturnType<ReturnType<typeof tevmViemExtension>>}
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
