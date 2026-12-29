import assert from 'node:assert/strict'

// The published 1.x implementation is no longer in the 2.x workspace.
export const sources = {
	tevm: {
		version: '1.0.0-next.149',
		integrity: 'sha512-3/9T8BogaN5LuqdOCkSonjyWcO7wmo+cap+jps3L3FjYl87SvcozXWLTUM4aTxS0G6HJTlJBIVEUqvvndwDKWw==',
	},
	'@tevm/common': {
		version: '1.0.0-next.148',
		integrity: 'sha512-JFi0FJRsSjR8lEeS5U2CYM8u5HZh0mijZADjHjh89yohfV4SATolHJ5wdKGkoa4Y4HGA+qXs62BX7HsgKFj/TA==',
	},
}

export function compatibilityManifest(source) {
	assert.ok(Object.hasOwn(sources, source.name))
	assert.equal(source.version, sources[source.name].version)
	const pkg = structuredClone(source)
	pkg.version = '1.0.0-next.150'
	pkg.repository = { ...pkg.repository, type: 'git', url: 'git+https://github.com/evmts/tevm.git' }
	const deps = pkg.dependencies
	for (const [name, range] of Object.entries(deps)) {
		if (!name.startsWith('@tevm/')) continue
		assert.match(range, /^\^?1\.0\.0-next\.(148|149)$/)
		deps[name] = range.replace(/^\^/, '')
	}
	if (pkg.name === 'tevm') {
		deps['@tevm/common'] = pkg.version
		// Config also pulls in effect via a prerelease range.
		deps['@tevm/effect'] = '1.0.0-next.148'
		// The 1.x VM imports EOFContainer, removed in EthereumJS 10.2.
		deps['@ethereumjs/evm'] = '10.1.3'
		deps['@ethereumjs/vm'] = '10.1.3'
	} else {
		// The generated chain presets import removed chains including ekta.
		// Alias only the runtime catalog. Declarations must see the app's
		// viem peer or ChainFees will be incompatible with createMemoryClient.
		deps['viem-legacy-chains'] = 'npm:viem@2.46.0'
	}
	return pkg
}

// Only the two published runtime entry points import the old chain catalog.
// Keep the public type imports, defineChain and other viem helpers on the peer.
export function useLegacyChains(entry) {
	const specifier = "'viem/chains'"
	assert.equal(entry.split(specifier).length, 2, 'Expected exactly one viem/chains import')
	return entry.replace(specifier, "'viem-legacy-chains/chains'")
}
