/**
 * Replaces the engine's built-in developer accounts with their real state. The engine gives ten well-known accounts
 * 10,000 ETH and nonce 0, and never asks upstream about them. Those accounts also exist on real chains, and they send
 * most transactions on local ones.
 *
 * Only accounts that the input mentions are read, so an ordinary transaction costs no extra requests.
 *
 * @param {(method: string, params?: unknown[]) => Promise<any>} request - Engine JSON-RPC access.
 * @param {import('./types.js').StateReader} reader - Real state.
 * @param {unknown} input - Block and transactions that can mention an account.
 * @returns {Promise<void>}
 *
 * @example
 * ```js
 * import { syncDeveloperAccounts } from './syncDeveloperAccounts.js'
 *
 * await syncDeveloperAccounts(engine.request, reader, [block, transaction])
 * ```
 */
export const syncDeveloperAccounts = async (request, reader, input) => {
	const mentions = JSON.stringify(input).toLowerCase()
	/** @type {import('viem').Address[]} */
	const accounts = await request('eth_accounts')
	const used = accounts.filter((address) => mentions.includes(address.slice(2).toLowerCase()))
	await Promise.all(
		used.map(async (address) => {
			const { balance, nonce, code } = await reader.account(address)
			await request('anvil_setBalance', [address, balance])
			await request('anvil_setNonce', [address, nonce])
			if (code !== '0x') await request('anvil_setCode', [address, code])
		}),
	)
}
