import { createZevmEngine } from '../../packages/node/dist/index.js'

// Deployoor signs locally. ZEVM already funds the same first four test accounts.
export async function createProvider({ chainId, nativeDispatch = process.env.TEVM_DISPATCH ?? 'sync' }) {
	const engine = createZevmEngine({
		chainId,
		hardfork: 'osaka',
		nativeDispatch,
	})
	await engine.ready()
	return engine
}
