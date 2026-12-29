/**
 * @param {unknown} value
 * @returns {value is import('viem').Hex}
 */
const isBytecode = (value) => typeof value === 'string' && value.length % 2 === 0 && /^0x[0-9a-fA-F]*$/.test(value)

/**
 * @param {unknown} value
 * @returns {value is import('viem').Hex}
 */
const isStorageWord = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(value)

/**
 * @param {import('@tevm/node').JsonValue | undefined} storage
 * @param {import('viem').Address} address
 * @returns {import('./TevmActions.js').GetAccountResult['storage']}
 */
function decodeStorage(storage, address) {
	if (storage === undefined || storage === null) return {}
	if (typeof storage !== 'object' || Array.isArray(storage)) {
		throw new Error(`zevm_getAccount returned invalid storage for ${address}`)
	}
	/** @type {import('./TevmActions.js').GetAccountResult['storage']} */
	const result = {}
	for (const [slot, value] of Object.entries(storage)) {
		if (!isStorageWord(slot)) throw new Error(`zevm_getAccount returned invalid storage key for ${address}`)
		if (!isStorageWord(value))
			throw new Error(`zevm_getAccount returned invalid storage value for ${address} at ${slot}`)
		result[slot] = value
	}
	return result
}

/**
 * Read native account state, decoding quantities to bigint.
 * @throws {Error} If the backend returns malformed quantities, bytecode or storage words.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./TevmActions.js').GetAccountParams} params
 * @returns {Promise<import('./TevmActions.js').GetAccountResult>}
 */
export async function tevmGetAccount(client, { address }) {
	const raw = await client.request({ method: 'zevm_getAccount', params: [address] })
	if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error(`zevm_getAccount returned a non-object response for ${address}`)
	}
	const { balance, nonce, code, storage } = raw
	if (typeof balance !== 'string' || !/^0x[0-9a-fA-F]+$/.test(balance)) {
		throw new Error(`zevm_getAccount returned an invalid balance for ${address}: ${String(balance)}`)
	}
	if (typeof nonce !== 'string' || !/^0x[0-9a-fA-F]+$/.test(nonce)) {
		throw new Error(`zevm_getAccount returned an invalid nonce for ${address}: ${String(nonce)}`)
	}
	if (!isBytecode(code)) {
		throw new Error(`zevm_getAccount returned invalid code for ${address}`)
	}
	return {
		address,
		balance: BigInt(balance),
		nonce: BigInt(nonce),
		deployedBytecode: code,
		storage: decodeStorage(storage, address),
	}
}
