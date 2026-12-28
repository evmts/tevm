import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Walk dependencies as seen by the importer. A flat scan would miss
// nested npm installs and pnpm's symlinked packages.
export function versions(directory, roots = ['tevm', 'viem', '@tevm/voltaire', 'esbuild']) {
	const resolved = {}
	const seen = new Set()
	function visit(parent, name) {
		for (let dir = parent; dir !== dirname(dir); dir = dirname(dir)) {
			const file = join(dir, 'node_modules', name, 'package.json')
			if (!existsSync(file)) continue
			const path = realpathSync(file)
			if (seen.has(path)) return
			seen.add(path)
			const pkg = JSON.parse(readFileSync(path, 'utf8'))
			const values = (resolved[name] ??= [])
			if (!values.includes(pkg.version)) values.push(pkg.version)
			for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies })) {
				if (
					dep.startsWith('@tevm/') ||
					['tevm', 'viem', '@evmts/zevm', '@ethereumjs/evm', '@nomicfoundation/edr'].includes(dep)
				) {
					visit(dirname(path), dep)
				}
			}
			return
		}
	}
	for (const name of roots) visit(directory, name)
	return resolved
}

export function verifyVersions(resolved, expected) {
	for (const [name, version] of Object.entries(expected)) {
		const found = resolved[name]
		if (found?.length !== 1 || found[0] !== version) {
			throw new Error(`Expected ${name}@${version}, found ${found?.join(', ') ?? 'nothing'}`)
		}
	}
}

export function knownDiagnostics({ kind, stage, resolved, diagnostics }) {
	if (!diagnostics?.length) return false
	if (kind === 'voltaire' && stage === 'bundle' && resolved['@tevm/voltaire']?.[0] === '0.7.0') {
		return diagnostics.every((text) => /^Could not resolve "(path|url|fs\/promises)"$/.test(text))
	}
	if (kind === 'latest' && stage === 'example' && resolved.tevm?.[0] === '1.0.0-next.149') {
		return diagnostics.every(
			(text) =>
				text ===
					"SyntaxError: The requested module '@ethereumjs/evm' does not provide an export named 'EOFContainer'" ||
				text === "SyntaxError: The requested module 'viem/chains' does not provide an export named 'ekta'",
		)
	}
	return false
}
