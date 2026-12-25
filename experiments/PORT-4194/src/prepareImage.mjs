import { digestOf } from './compileSystem.mjs'
import { applyBatches, encodeBatches, encodePatches, sendBatches } from './applyPatches.mjs'
import { SystemError } from './SystemError.mjs'

/**
 * Check an image once and return an installer that loads it into any number of nodes, native or WASM.
 * The digest detects damage and drift. It is not a signature.
 */
export const prepareImage = (image) => {
	if (image?.format !== 1) throw new SystemError('BAD_FORMAT', 'Unsupported system image format')
	if (digestOf(image) !== image.digest) throw new SystemError('BAD_DIGEST', 'System image does not match its digest')
	const encoded = encodePatches(image.accounts)
	const addresses = Object.keys(image.accounts)
	const probes = encodeBatches([
		['eth_chainId'],
		...addresses.flatMap((address) => [
			['eth_getCode', address, 'latest'],
			['eth_getTransactionCount', address, 'latest'],
		]),
	])
	return async (engine) => {
		const [chain, ...state] = await sendBatches(engine, probes)
		if (image.chainId !== null && BigInt(chain.result) !== BigInt(image.chainId))
			throw new SystemError('WRONG_CHAIN', `Image was built for chain ${image.chainId}, but the node is chain ${BigInt(chain.result)}`)
		const used = state.findIndex(({ result }) => result !== '0x' && result !== '0x0')
		if (used >= 0) throw new SystemError('COLLISION', `${addresses[used >> 1]} is already in use`)
		await applyBatches(engine, encoded)
	}
}
