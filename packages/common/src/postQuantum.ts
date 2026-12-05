import type { Address } from 'viem'

/**
 * Post-quantum hardfork progression shared across Voltaire, Guillotine, ZEVM, and TEVM.
 */
export const POST_QUANTUM_HARDFORKS = {
	osaka: {
		name: 'osaka',
		aliases: ['fusaka'] as const,
		eips: [7823, 7825, 7883, 7918, 7934, 7939, 7951] as const,
		eip8141: false,
	},
	amsterdam: {
		name: 'amsterdam',
		aliases: ['glamsterdam'] as const,
		eips: [2780, 7843, 7928, 8037] as const,
		eip8141: false,
	},
	bogota: {
		name: 'bogota',
		aliases: ['hegota'] as const,
		eips: [8141, 8250, 8288] as const,
		eip8141: true,
	},
} as const

export type PostQuantumHardfork = keyof typeof POST_QUANTUM_HARDFORKS

/**
 * Opt-in post-quantum precompile addresses aligned across Voltaire, Guillotine,
 * Guillotine Mini, and ZEVM. Disabled on mainnet L1 hardforks by default.
 */
export const POST_QUANTUM_PRECOMPILES = {
	MLDSA44: '0x0000000000000000000000000000000000000200' as Address,
	MLDSA65: '0x0000000000000000000000000000000000000201' as Address,
	MLDSA87: '0x0000000000000000000000000000000000000202' as Address,
	NTT: '0x0000000000000000000000000000000000000203' as Address,
	LEAN_SPHINCS: '0x0000000000000000000000000000000000000204' as Address,
} as const

export type PostQuantumPrecompileName = keyof typeof POST_QUANTUM_PRECOMPILES

export type PostQuantumOptions = {
	/** Enable EIP-8141 Frame Transaction opcodes & EIP-8250 keyed nonces. */
	enableEip8141?: boolean
	/** Enable opt-in PQ precompiles (`0x0200`–`0x0204`). Disabled on mainnet L1 forks. */
	enablePqPrecompiles?: boolean
}
