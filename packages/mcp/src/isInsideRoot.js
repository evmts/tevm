import { isAbsolute, relative, sep } from 'node:path'

/**
 * Reports whether a resolved path is a root directory or lies below it.
 * Names that merely start with two dots, such as `..foo.sol`, stay inside.
 *
 * @param {string} root - Real root path.
 * @param {string} candidate - Real or resolved candidate path.
 * @returns {boolean} True when the candidate is the root or below it.
 *
 * @example
 * ```js
 * import { isInsideRoot } from './isInsideRoot.js'
 *
 * isInsideRoot('/work/app', '/work/app/src/A.sol') // true
 * isInsideRoot('/work/app', '/work/other') // false
 * ```
 */
export const isInsideRoot = (root, candidate) => {
	const offset = relative(root, candidate)
	if (offset === '') return true
	return offset !== '..' && !offset.startsWith(`..${sep}`) && !isAbsolute(offset)
}
