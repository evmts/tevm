import { describe, expect, it } from 'vitest'
import { POST_QUANTUM_HARDFORKS, POST_QUANTUM_PRECOMPILES } from './index.js'

describe('post-quantum common metadata', () => {
	it('exposes OSAKA, AMSTERDAM, and BOGOTA hardfork definitions', () => {
		expect(POST_QUANTUM_HARDFORKS.osaka.eip8141).toBe(false)
		expect(POST_QUANTUM_HARDFORKS.amsterdam.aliases).toContain('glamsterdam')
		expect(POST_QUANTUM_HARDFORKS.bogota.aliases).toContain('hegota')
		expect(POST_QUANTUM_HARDFORKS.bogota.eips).toEqual([8141, 8250, 8288])
		expect(POST_QUANTUM_HARDFORKS.bogota.eip8141).toBe(true)
	})

	it('exposes opt-in PQ precompile addresses 0x0200..0x0204', () => {
		expect(POST_QUANTUM_PRECOMPILES.MLDSA44).toBe('0x0000000000000000000000000000000000000200')
		expect(POST_QUANTUM_PRECOMPILES.MLDSA65).toBe('0x0000000000000000000000000000000000000201')
		expect(POST_QUANTUM_PRECOMPILES.MLDSA87).toBe('0x0000000000000000000000000000000000000202')
		expect(POST_QUANTUM_PRECOMPILES.NTT).toBe('0x0000000000000000000000000000000000000203')
		expect(POST_QUANTUM_PRECOMPILES.LEAN_SPHINCS).toBe('0x0000000000000000000000000000000000000204')
	})
})
