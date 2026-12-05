import { describe, expect, it } from 'vitest'
import {
	abstract,
	arbitrum,
	arbitrumSepolia,
	avalanche,
	base,
	baseSepolia,
	berachain,
	blast,
	bsc,
	celo,
	chainsById,
	fraxtal,
	getCommonByChainId,
	gnosis,
	holesky,
	hoodi,
	hyperEvm,
	ink,
	katana,
	lens,
	linea,
	mainnet,
	mantle,
	megaeth,
	mode,
	monad,
	optimism,
	optimismSepolia,
	plumeMainnet,
	polygon,
	scroll,
	sei,
	sepolia,
	soneium,
	sonic,
	story,
	taiko,
	tempoMainnet,
	tevmDefault,
	unichain,
	worldchain,
	zksync,
	zora,
} from './index.js'

describe('@tevm/common chain lookup registry', () => {
	it('resolves major EVM mainnets and testnets canonically in O(1)', () => {
		const expected = [
			[1, mainnet],
			[10, optimism],
			[56, bsc],
			[100, gnosis],
			[130, unichain],
			[137, polygon],
			[143, monad],
			[146, sonic],
			[232, lens],
			[252, fraxtal],
			[324, zksync],
			[480, worldchain],
			[999, hyperEvm],
			[1329, sei],
			[1514, story],
			[1868, soneium],
			[2741, abstract],
			[4217, tempoMainnet],
			[4326, megaeth],
			[5000, mantle],
			[8453, base],
			[17000, holesky],
			[31337, tevmDefault],
			[34443, mode],
			[42161, arbitrum],
			[42220, celo],
			[43114, avalanche],
			[57073, ink],
			[59144, linea],
			[80094, berachain],
			[81457, blast],
			[84532, baseSepolia],
			[98866, plumeMainnet],
			[167000, taiko],
			[421614, arbitrumSepolia],
			[534352, scroll],
			[560048, hoodi],
			[747474, katana],
			[7777777, zora],
			[11155111, sepolia],
			[11155420, optimismSepolia],
		] as const

		for (const [chainId, chain] of expected) {
			expect(getCommonByChainId(chainId)).toBe(chain)
			expect(chainsById[chainId]).toBe(chain)
		}
	})

	it('resolves colliding chain IDs deterministically to canonical primary chains', () => {
		expect(getCommonByChainId(31337)).toBe(tevmDefault)
		expect(getCommonByChainId(8453)).toBe(base)
		expect(getCommonByChainId(84532)).toBe(baseSepolia)
		expect(getCommonByChainId(999)).toBe(hyperEvm)
		expect(getCommonByChainId(4217)).toBe(tempoMainnet)
		expect(getCommonByChainId(324)).toBe(zksync)
	})

	it('returns undefined for unregistered, non-positive, or invalid chain IDs', () => {
		for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
			expect(getCommonByChainId(invalid)).toBeUndefined()
		}
		expect(getCommonByChainId(999_999_999_991)).toBeUndefined()
	})

	it('is frozen and round-trips every registered chain ID consistently', () => {
		expect(Object.isFrozen(chainsById)).toBe(true)
		const entries = Object.entries(chainsById)
		expect(entries.length).toBeGreaterThan(700)
		for (const [key, chain] of entries) {
			const id = Number(key)
			expect(chain.id).toBe(id)
			expect(getCommonByChainId(id)).toBe(chain)
		}
	})

	it('agrees with chainsById across 1,000 deterministic sampled IDs and neighbor boundaries', () => {
		let seed = 0x5eed1234
		const next = () => {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			return seed
		}
		for (let i = 0; i < 1_000; i++) {
			const id = i % 2 === 0 ? next() % 100_000 : (next() & 0x1fffff) * 2 ** 32 + next()
			expect(getCommonByChainId(id)).toBe(chainsById[id])
		}
		for (const chain of Object.values(chainsById)) {
			if (chain.id > 1) {
				expect(getCommonByChainId(chain.id - 1)).toBe(chainsById[chain.id - 1])
			}
			if (chain.id < Number.MAX_SAFE_INTEGER) {
				expect(getCommonByChainId(chain.id + 1)).toBe(chainsById[chain.id + 1])
			}
		}
	})
})
