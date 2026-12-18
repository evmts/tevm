import type { POST_QUANTUM_HARDFORKS, POST_QUANTUM_PRECOMPILES } from './postQuantum.js'

export type { Chain as Common } from 'viem'
export * from 'viem/chains'
export { foundry as tevmDefault } from 'viem/chains'
export { chainsById, getCommonByChainId } from './chains.js'
export { POST_QUANTUM_HARDFORKS, POST_QUANTUM_PRECOMPILES } from './postQuantum.js'

export type PostQuantumHardfork = keyof typeof POST_QUANTUM_HARDFORKS

export type PostQuantumPrecompileName = keyof typeof POST_QUANTUM_PRECOMPILES

export type PostQuantumOptions = {
	/** Enable EIP-8141 Frame Transaction opcodes & EIP-8250 keyed nonces. */
	enableEip8141?: boolean
	/** Enable opt-in PQ precompiles (`0x0200`–`0x0204`). Disabled on mainnet L1 forks. */
	enablePqPrecompiles?: boolean
}
