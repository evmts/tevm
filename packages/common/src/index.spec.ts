import { readFileSync } from 'node:fs'
import * as viemChains from 'viem/chains'
import { describe, expect, it } from 'vitest'
import * as commonExports from './index.js'
import { base, foundry, mainnet, optimism, sepolia, tevmDefault } from './index.js'

describe('@tevm/common', () => {
	it('uses viem chain definitions for native node configuration', () => {
		expect(tevmDefault).toBe(viemChains.foundry)
		expect(tevmDefault.id).toBe(31337)
		expect(foundry).toBe(viemChains.foundry)
		expect(mainnet).toBe(viemChains.mainnet)
		expect(optimism).toBe(viemChains.optimism)
		expect(base).toBe(viemChains.base)
		expect(sepolia).toBe(viemChains.sepolia)
	})

	it('indexes every viem chain in the generated API reference', () => {
		const index = readFileSync(new URL('../docs/globals.md', import.meta.url), 'utf8')
			.replaceAll('~~', '')
			.replaceAll('\\_', '_')
		// TypeDoc gives aliases such as tempoMainnet a reference heading instead of a separate page.
		const names = new Set<string>()
		for (const [, name] of index.matchAll(/^- \[(\w+)\]\(variables\//gm)) {
			if (name) names.add(name)
		}
		for (const [, alias] of index.matchAll(/^### (\w+)$/gm)) {
			if (alias) names.add(alias)
		}
		const missing = Object.keys(viemChains).filter((name) => !names.has(name))
		expect(missing, 'Run pnpm --filter @tevm/common generate:docs').toEqual([])
	})

	it('re-exports every chain from viem/chains without missing or stale references', () => {
		const viemKeys = Object.keys(viemChains)
		expect(viemKeys.length).toBeGreaterThan(100)
		for (const key of viemKeys) {
			expect(commonExports).toHaveProperty(key)
			expect((commonExports as Record<string, unknown>)[key]).toBe((viemChains as Record<string, unknown>)[key])
		}
		for (const [key, value] of Object.entries(commonExports)) {
			expect(value, `export ${key} should be defined`).toBeDefined()
		}
	})
})

describe('@tevm/common export surface', () => {
	it('adds only the documented tevm runtime exports on top of viem/chains', () => {
		const viemKeys = new Set(Object.keys(viemChains))
		const tevmOnlyKeys = Object.keys(commonExports)
			.filter((key) => !viemKeys.has(key))
			.sort()
		expect(tevmOnlyKeys).toEqual([
			'POST_QUANTUM_HARDFORKS',
			'POST_QUANTUM_PRECOMPILES',
			'chainsById',
			'getCommonByChainId',
			'tevmDefault',
		])
	})
})
