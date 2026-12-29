import fc from 'fast-check'
import { afterEach, expect, it, vi } from 'vitest'
import { hexBytesArb } from './arbitraries.js'

afterEach(() => {
	vi.unstubAllEnvs()
	vi.resetModules()
})

it('honors each explicit campaign budget over the property default', async () => {
	vi.stubEnv('TEVM_FUZZ_MODE', 'campaign')
	vi.stubEnv('TEVM_FUZZ_RUNS', '501')
	vi.stubEnv('TEVM_FUZZ_IO_RUNS', '121')
	vi.stubEnv('TEVM_FUZZ_MODEL_RUNS', '51')
	const { fcParams } = await import('./config.js')
	expect(fcParams('pure', { numRuns: 10 }).numRuns).toBe(501)
	expect(fcParams('io', { numRuns: 10 }).numRuns).toBe(121)
	expect(fcParams('model', { numRuns: 10 }).numRuns).toBe(51)
})

it('uses the property default when there is no valid environment budget', async () => {
	vi.stubEnv('TEVM_FUZZ_RUNS', undefined)
	vi.stubEnv('TEVM_FUZZ_IO_RUNS', '0')
	const { fcParams } = await import('./config.js')
	expect(fcParams('pure', { numRuns: 15 }).numRuns).toBe(15)
	expect(fcParams('io', { numRuns: 8 }).numRuns).toBe(8)
	expect(fcParams('pure').numRuns).toBe(250)
})

it('generates values across the whole declared size range', () => {
	const sample = { numRuns: 2_000, seed: 1 }
	const byteLengths = new Set(fc.sample(hexBytesArb(0, 96), sample).map((hex) => (hex.length - 2) / 2))
	// Lengths on both sides of the 32-byte ABI word boundary, and past two words.
	for (const length of [0, 31, 32, 33, 64, 65, 96]) expect(byteLengths).toContain(length)

	const noop: fc.Command<object, object> = { check: () => true, run: () => {}, toString: () => 'noop' }
	const commandCounts = fc
		.sample(fc.commands([fc.constant(noop)], { maxCommands: 30 }), sample)
		.map((commands) => [...commands].length)
	expect(Math.max(...commandCounts)).toBe(30)
})
