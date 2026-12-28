/**
 * Validate and capture the fork identity before asynchronous engine initialization.
 * @param {import('./ZevmEngine.js').ZevmEngineOptions['fork']} fork
 * @returns {import('./ZevmEngine.js').ZevmEngineOptions['fork']} An independent copy of the requested fork.
 * @throws {TypeError} When a fork option is malformed.
 */
export const resolveFork = (fork) => {
	if (fork === undefined) return undefined
	if (fork === null || typeof fork !== 'object' || Array.isArray(fork))
		throw new TypeError('fork must be an options object')
	const { url, blockHash, blockNumber, cacheDir } = fork
	if (typeof url !== 'string' || url.trim() === '') throw new TypeError('fork.url must be a non-empty string')
	if (blockHash !== undefined && (typeof blockHash !== 'string' || !/^0x[\da-fA-F]{64}$/.test(blockHash)))
		throw new TypeError('fork.blockHash must be a 32-byte 0x-prefixed hex string')
	if (blockNumber !== undefined && (!Number.isSafeInteger(blockNumber) || blockNumber < 0))
		throw new TypeError('blockNumber must be an unsigned safe integer')
	if (cacheDir !== undefined && (typeof cacheDir !== 'string' || cacheDir === ''))
		throw new TypeError('fork.cacheDir must be a non-empty string')
	return {
		url,
		...(blockHash === undefined ? {} : { blockHash }),
		...(blockNumber === undefined ? {} : { blockNumber }),
		...(cacheDir === undefined ? {} : { cacheDir }),
	}
}
