export type { Chain as Common } from 'viem'
export * from 'viem/chains'
export { foundry as tevmDefault } from 'viem/chains'
export {
	POST_QUANTUM_HARDFORKS,
	POST_QUANTUM_PRECOMPILES,
	type PostQuantumHardfork,
	type PostQuantumOptions,
	type PostQuantumPrecompileName,
} from './postQuantum.js'
