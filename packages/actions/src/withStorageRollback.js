/**
 * Save a storage word before writing and restore it on failure.
 * @template T
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Address} address
 * @param {import('viem').Hex} slot
 * @param {(write: (word: import('@tevm/node').JsonValue) => Promise<void>) => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withStorageRollback(client, address, slot, run) {
	const read = () => client.request({ method: 'eth_getStorageAt', params: [address, slot, 'latest'] })
	const previous = await read()
	if (typeof previous !== 'string' || !/^0x[\da-fA-F]{64}$/.test(previous))
		throw new Error(`Invalid saved word for slot ${slot} on ${address}`)
	let attempted = false
	/** @param {import('@tevm/node').JsonValue} word */
	const write = async (word) => {
		attempted = true
		const result = await client.request({ method: 'anvil_setStorageAt', params: [address, slot, word] })
		if (result === false) throw new Error(`anvil_setStorageAt rejected slot ${slot} on ${address}`)
	}
	try {
		return await run(write)
	} catch (error) {
		if (attempted) {
			try {
				await write(previous)
				const restored = await read()
				if (typeof restored !== 'string' || restored.toLowerCase() !== previous.toLowerCase())
					throw new Error('Restored storage does not match the saved word')
			} catch (restoreError) {
				throw new AggregateError([error, restoreError], `Failed to restore slot ${slot} on ${address} after ${error}`)
			}
		}
		throw error
	}
}
