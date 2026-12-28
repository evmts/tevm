import { readFile, stat } from 'node:fs/promises'

const MAX_BYTES = 64 * 1024 * 1024

/**
 * Reads a text file that the user named. A missing file is reported by the name that the user typed.
 *
 * @param {string} path - File to open.
 * @param {string} [name] - Name for errors. Default: the path.
 * @returns {Promise<string>} File contents.
 * @throws {Error} When the file is missing, is a directory, or is larger than 64 MiB.
 *
 * @example
 * ```js
 * import { readTextFile } from './readTextFile.js'
 *
 * await readTextFile('revert.json')
 * ```
 */
export const readTextFile = async (path, name = path) => {
	try {
		if ((await stat(path)).size > MAX_BYTES) throw new Error(`${name} is larger than 64 MiB.`)
		return await readFile(path, 'utf8')
	} catch (error) {
		const { code } = /** @type {NodeJS.ErrnoException} */ (error)
		if (code === 'ENOENT') throw new Error(`${name} does not exist.`)
		if (code === 'EISDIR') throw new Error(`${name} is a directory.`)
		throw error
	}
}
