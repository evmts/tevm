/**
 * Code that only the chain's node can run. No transaction can deploy code that starts with 0xef, so `0xef` is a
 * placeholder, which Base uses for its B20 tokens. Arbitrum Stylus programs are WebAssembly behind a fixed prefix.
 */
const NATIVE_CODE = /^0x(?:ef|eff000[0-9a-f]*)$/i
/** The placeholder of Arbitrum's precompiles. On other chains, this is a contract that always fails. */
const ARBITRUM_PRECOMPILE = '0xfe'

/** @param {import('./types.js').CallFrame} frame @returns {import('viem').Address[]} */
const stoppedAt = (frame) => [
	...(frame.to && /invalid opcode/i.test(frame.error ?? '') ? [frame.to] : []),
	...(frame.calls ?? []).flatMap(stoppedAt),
]

/**
 * Finds a called contract that is not EVM code. Its code starts with an invalid instruction, so a local run fails there
 * although the chain does not.
 *
 * @param {Pick<Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>, 'request'>} engine - Open engine.
 * @param {import('./types.js').CallFrame} frame - Call tree of the local run.
 * @param {boolean} [isArbitrum] - Whether the chain is built on Arbitrum.
 * @returns {Promise<import('viem').Address | undefined>} First such contract.
 *
 * @example
 * ```js
 * import { findNativeContract } from './findNativeContract.js'
 *
 * const native = await findNativeContract(run.engine, run.frame)
 * ```
 */
export const findNativeContract = async (engine, frame, isArbitrum = false) => {
	for (const address of new Set(stoppedAt(frame))) {
		const code = await engine.request('eth_getCode', [address, 'latest'])
		if (NATIVE_CODE.test(code) || (isArbitrum && code === ARBITRUM_PRECOMPILE)) return address
	}
	return undefined
}
