/**
 * Apply normalized account overrides and storage patches inside a snapshot.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {Record<string, import('./normalizeStateOverride.js').AccountOverride>} stateOverride
 * @returns {Promise<void>}
 */
export async function applyStateOverride(client, stateOverride) {
	for (const [address, account] of Object.entries(stateOverride)) {
		/** @param {string} method @param {string[]} args */
		const set = async (method, ...args) => {
			if ((await client.request({ method, params: [address, ...args] })) === false)
				throw new Error(`${method} rejected override on ${address}`)
		}
		for (const [field, method] of /** @type {const} */ ([
			['balance', 'anvil_setBalance'],
			['nonce', 'anvil_setNonce'],
			['code', 'anvil_setCode'],
		])) {
			const value = account[field]
			if (value !== undefined) await set(method, value)
		}
		for (const [slot, value] of Object.entries(account.stateDiff ?? {})) await set('anvil_setStorageAt', slot, value)
	}
}
