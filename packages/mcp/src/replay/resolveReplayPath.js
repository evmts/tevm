import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isInsideRoot } from '../isInsideRoot.js'

/**
 * Resolves a replay file path and rejects anything outside the allowed roots, including through symlinks. Relative
 * paths start at the first allowed root.
 *
 * @param {string} path - Requested file path.
 * @param {readonly string[]} allowedRoots - Directories the server may use.
 * @returns {string} Absolute path whose directory exists inside an allowed root.
 *
 * @example
 * ```js
 * import { resolveReplayPath } from './resolveReplayPath.js'
 *
 * resolveReplayPath('revert.tevm.json', [process.cwd()])
 * ```
 */
export const resolveReplayPath = (path, allowedRoots) => {
	const roots = allowedRoots.filter((root) => isAbsolute(root) && existsSync(root)).map((root) => realpathSync(root))
	const base = roots[0]
	if (!base) throw new Error('No allowed project root exists.')
	const outside = () => new Error(`${path} is outside the allowed roots (${allowedRoots.join(', ')}).`)
	const target = resolve(base, path)
	const lexical = [...allowedRoots.map((root) => resolve(root)), ...roots]
	if (!lexical.some((root) => isInsideRoot(root, target))) throw outside()
	if (!existsSync(dirname(target))) throw new Error(`The directory of ${path} does not exist.`)
	// A symlink whose target does not exist would create the file wherever it points.
	if (!existsSync(target) && lstatSync(target, { throwIfNoEntry: false }))
		throw new Error(`${path} is a broken symlink.`)
	const real = existsSync(target) ? realpathSync(target) : join(realpathSync(dirname(target)), basename(target))
	if (!roots.some((root) => isInsideRoot(root, real))) throw outside()
	return real
}
