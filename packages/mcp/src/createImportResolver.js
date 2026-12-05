import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isInsideRoot } from './isInsideRoot.js'

/**
 * Creates a solc import callback that reads only `.sol` files from inside a project directory.
 * Paths arrive after solc applies remappings. Each import is tried at the project root, then under
 * `node_modules`. Non-`.sol` paths, and paths that escape the root directly or through a symlink, are refused,
 * so solc diagnostics can never echo the contents of `.env`, keys, or other non-Solidity files.
 *
 * @param {string} root - Real project directory, already validated by `resolveProjectRoot`.
 * @returns {(importPath: string) => {contents: string} | {error: string}} A solc `import` callback.
 *
 * @example
 * ```js
 * import solc from 'solc'
 * import { createImportResolver } from './createImportResolver.js'
 *
 * solc.compile(JSON.stringify(input), { import: createImportResolver('/work/project') })
 * ```
 */
export const createImportResolver = (root) => (importPath) => {
	if (!importPath.endsWith('.sol')) return { error: `Import "${importPath}" is not a .sol file` }
	for (const base of [root, join(root, 'node_modules')]) {
		const candidate = resolve(base, importPath)
		if (!isInsideRoot(root, candidate)) return { error: `Import "${importPath}" resolves outside projectRoot` }
		if (!existsSync(candidate)) continue
		const real = realpathSync(candidate)
		if (!isInsideRoot(root, real)) return { error: `Import "${importPath}" resolves outside projectRoot` }
		if (!real.endsWith('.sol')) return { error: `Import "${importPath}" is not a .sol file` }
		if (statSync(real).isFile()) return { contents: readFileSync(real, 'utf8') }
	}
	return { error: `Import "${importPath}" was not found under projectRoot` }
}
