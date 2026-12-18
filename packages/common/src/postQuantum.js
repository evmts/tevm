/**
 * Post-quantum hardfork progression shared across Voltaire, Guillotine, ZEVM, and TEVM.
 */
export const POST_QUANTUM_HARDFORKS = /** @type {const} */ ({
	osaka: {
		name: 'osaka',
		aliases: ['fusaka'],
		eips: [7823, 7825, 7883, 7918, 7934, 7939, 7951],
		eip8141: false,
	},
	amsterdam: {
		name: 'amsterdam',
		aliases: ['glamsterdam'],
		eips: [2780, 7843, 7928, 8037],
		eip8141: false,
	},
	bogota: {
		name: 'bogota',
		aliases: ['hegota'],
		eips: [8141, 8250, 8288],
		eip8141: true,
	},
})

/**
 * Opt-in post-quantum precompile addresses aligned across Voltaire, Guillotine,
 * Guillotine Mini, and ZEVM. Disabled on mainnet L1 hardforks by default.
 */
export const POST_QUANTUM_PRECOMPILES = /** @type {const} */ ({
	MLDSA44: /** @type {import('viem').Address} */ ('0x0000000000000000000000000000000000000200'),
	MLDSA65: /** @type {import('viem').Address} */ ('0x0000000000000000000000000000000000000201'),
	MLDSA87: /** @type {import('viem').Address} */ ('0x0000000000000000000000000000000000000202'),
	NTT: /** @type {import('viem').Address} */ ('0x0000000000000000000000000000000000000203'),
	LEAN_SPHINCS: /** @type {import('viem').Address} */ ('0x0000000000000000000000000000000000000204'),
})
