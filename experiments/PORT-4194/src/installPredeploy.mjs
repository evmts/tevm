import { applyBatches, encodePatches } from './applyPatches.mjs'
import { constructAt } from './constructAt.mjs'
import { SystemError } from './SystemError.mjs'

/**
 * Best improvement on the current stack: run one predeploy's constructor inside the caller's own node.
 * The caller orders dependencies, and every fresh node repeats the work.
 */
export const installPredeploy = async (engine, options) => {
	const { patches, reverted } = await constructAt(engine.request, { audit: false, ...options })
	if (reverted) throw new SystemError('CONSTRUCTOR_REVERTED', `Constructor at ${options.address} reverted`, { cause: reverted })
	await applyBatches(engine, encodePatches(patches))
}
