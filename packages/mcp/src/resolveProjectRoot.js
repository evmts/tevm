import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { isInsideRoot } from './isInsideRoot.js'

/**
 * Validates a caller-supplied `projectRoot` and returns its real path.
 * The real path must be one of `allowedRoots`, or lie below one, after symlinks are resolved.
 * This stops an agent from pointing the compiler at `/`, a home directory, or any other directory the
 * server operator did not allow.
 *
 * @param {string} projectRoot - Absolute project directory requested by the caller.
 * @param {readonly string[]} allowedRoots - Directories the server operator allows. Defaults to `process.cwd()` upstream.
 * @returns {string} The real project directory.
 *
 * @example
 * ```js
 * import { resolveProjectRoot } from './resolveProjectRoot.js'
 *
 * resolveProjectRoot('/work/app/contracts', ['/work/app']) // '/work/app/contracts'
 * resolveProjectRoot('/', ['/work/app']) // throws
 * ```
 */
export const resolveProjectRoot = (projectRoot, allowedRoots) => {
	if (!isAbsolute(projectRoot)) throw new Error(`projectRoot must be an absolute path: ${projectRoot}`)
	if (!existsSync(projectRoot) || !statSync(projectRoot).isDirectory())
		throw new Error(`projectRoot is not a directory: ${projectRoot}`)
	const root = realpathSync(projectRoot)
	const allowed = allowedRoots
		.filter((entry) => isAbsolute(entry) && existsSync(entry))
		.map((entry) => realpathSync(entry))
	if (!allowed.some((entry) => isInsideRoot(entry, root)))
		throw new Error(
			`projectRoot ${projectRoot} is outside the allowed project roots (${allowedRoots.join(', ')}). Start the server from the project directory or pass allowedProjectRoots.`,
		)
	return root
}
