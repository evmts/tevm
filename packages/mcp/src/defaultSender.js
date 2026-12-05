import { rpc } from './rpc.js'

/**
 * Returns the first funded developer account of a session, used when a call names no sender.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @returns {Promise<`0x${string}`>} The default sender address.
 *
 * @example
 * ```js
 * import { defaultSender } from './defaultSender.js'
 *
 * const from = await defaultSender(client)
 * ```
 */
export const defaultSender = async (client) => {
	const accounts = /** @type {Array<`0x${string}`>} */ (await rpc(client, 'eth_accounts'))
	const first = accounts[0]
	if (!first) throw new Error('The session has no developer accounts; provide an explicit from address')
	return first
}
