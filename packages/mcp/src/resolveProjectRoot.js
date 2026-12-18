import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { isInsideRoot } from './isInsideRoot.js'

/**
 * Validates a caller-supplied `projectRoot` and returns its real path.
 * Performs a lexical boundary check before probing the filesystem so paths outside `allowedRoots`
 * cannot be used as a host directory existence oracle, then verifies again after resolving symlinks.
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
	const outsideError = () =>
		new Error(
			`projectRoot ${projectRoot} is outside the allowed project roots (${allowedRoots.join(', ')}). Start the server from the project directory or pass allowedProjectRoots.`,
		)
	const lexicalTarget = resolve(projectRoot)
	const lexicalAllowed = allowedRoots.filter((entry) => isAbsolute(entry)).map((entry) => resolve(entry))
	const realAllowed = allowedRoots
		.filter((entry) => isAbsolute(entry) && existsSync(entry))
		.map((entry) => realpathSync(entry))
	const candidateAllowed = [...lexicalAllowed, ...realAllowed]
	if (!candidateAllowed.some((entry) => isInsideRoot(entry, lexicalTarget))) throw outsideError()
	if (!existsSync(lexicalTarget) || !statSync(lexicalTarget).isDirectory()) {
		throw new Error(`projectRoot is not a directory: ${projectRoot}`)
	}
	const root = realpathSync(lexicalTarget)
	if (!realAllowed.some((entry) => isInsideRoot(entry, root))) throw outsideError()
	return root
}
