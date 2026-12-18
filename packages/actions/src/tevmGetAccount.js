/**
 * Read native account state, decoding quantities to bigint.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./TevmActions.js').GetAccountParams} params
 * @returns {Promise<import('./TevmActions.js').GetAccountResult>}
 */
export async function tevmGetAccount(client, { address }) {
	const raw = await client.request({ method: 'zevm_getAccount', params: [address] })
	if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error(`zevm_getAccount returned a non-object response for ${address}`)
	}
	const account = /** @type {{balance?: unknown; nonce?: unknown; code?: unknown; storage?: unknown}} */ (raw)
	if (typeof account.balance !== 'string' || !/^0x[0-9a-fA-F]+$/.test(account.balance)) {
		throw new Error(`zevm_getAccount returned an invalid balance for ${address}: ${String(account.balance)}`)
	}
	if (typeof account.nonce !== 'string' || !/^0x[0-9a-fA-F]+$/.test(account.nonce)) {
		throw new Error(`zevm_getAccount returned an invalid nonce for ${address}: ${String(account.nonce)}`)
	}
	if (typeof account.code !== 'string') {
		throw new Error(`zevm_getAccount returned invalid code for ${address}`)
	}
	return {
		address,
		balance: BigInt(account.balance),
		nonce: BigInt(account.nonce),
		deployedBytecode: /** @type {import('viem').Hex} */ (account.code),
		storage: /** @type {Record<import('viem').Hex, import('viem').Hex>} */ (account.storage ?? {}),
	}
}
