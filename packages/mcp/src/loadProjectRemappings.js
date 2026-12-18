import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isInsideRoot } from './isInsideRoot.js'

/** A TOML table header line, for example `[profile.ci]`. */
const tableHeader = /^\s*\[[^\]]*\]\s*(?:#.*)?$/
const MAX_CONFIG_BYTES = 256 * 1024

/**
 * Strips unquoted `# ...` TOML comments from a line while respecting basic (`"`) and literal (`'`) strings.
 *
 * @param {string} line
 * @returns {string}
 */
const stripTomlComment = (line) => {
	let quote = ''
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]
		if (quote === '"') {
			if (ch === '\\') i++
			else if (ch === '"') quote = ''
		} else if (quote === "'") {
			if (ch === "'") quote = ''
		} else if (ch === '"' || ch === "'") {
			quote = ch
		} else if (ch === '#') {
			return line.slice(0, i)
		}
	}
	return line
}

/**
 * Returns the real path of an entry in the project when it exists and stays inside the root.
 *
 * @param {string} root - Real project directory.
 * @param {string} name - Path relative to the root.
 * @returns {string | undefined} The real path, or undefined when the entry is missing.
 */
const realInside = (root, name) => {
	const path = join(root, name)
	if (!existsSync(path)) return undefined
	const real = realpathSync(path)
	if (!isInsideRoot(root, real)) throw new Error(`${name} resolves outside projectRoot`)
	return real
}

/**
 * Reads a project file through `realInside`.
 *
 * @param {string} root - Real project directory.
 * @param {string} name - File name relative to the root.
 * @returns {string} File contents, or an empty string when the file is missing.
 */
const readInside = (root, name) => {
	const real = realInside(root, name)
	if (!real) return ''
	const stats = statSync(real)
	if (!stats.isFile()) return ''
	if (stats.size > MAX_CONFIG_BYTES) throw new Error(`${name} exceeds maximum size of ${MAX_CONFIG_BYTES} bytes`)
	return readFileSync(real, 'utf8')
}

/**
 * Extracts quoted strings from the `remappings = [...]` array of the `[profile.default]` table.
 *
 * @param {string} toml - foundry.toml contents.
 * @returns {string[]} Remappings in file order.
 */
const parseFoundryToml = (toml) => {
	const lines = toml.split(/\r?\n/)
	const start = lines.findIndex((line) => /^\s*\[profile\.default\]\s*(?:#.*)?$/.test(line))
	if (start < 0) return []
	const rest = lines.slice(start + 1)
	const end = rest.findIndex((line) => tableHeader.test(line))
	const table = (end < 0 ? rest : rest.slice(0, end)).map(stripTomlComment).join('\n')
	const block = /^\s*remappings\s*=\s*\[([\s\S]*?)\]/m.exec(table)?.[1]
	if (!block) return []
	return Array.from(block.matchAll(/"([^"]*)"|'([^']*)'/g), (match) => (match[1] ?? match[2] ?? '').trim()).filter(
		(entry) => entry.length > 0,
	)
}

/**
 * Derives Foundry's automatic `lib/<name>` remappings: `<name>/=lib/<name>/src/` when `src/` exists,
 * otherwise `<name>/=lib/<name>/`. Dangling symlinks or libraries outside the root are skipped.
 *
 * @param {string} root - Real project directory.
 * @returns {string[]} Automatic remappings sorted by library name.
 */
const libRemappings = (root) => {
	const lib = realInside(root, 'lib')
	if (!lib || !statSync(lib).isDirectory()) return []
	return readdirSync(lib)
		.sort()
		.flatMap((name) => {
			/** @type {string} */
			let real
			try {
				real = realpathSync(join(lib, name))
				if (!isInsideRoot(root, real) || !statSync(real).isDirectory()) return []
			} catch {
				return []
			}
			const src = join(real, 'src')
			let hasSrc = false
			try {
				hasSrc = existsSync(src) && isInsideRoot(root, realpathSync(src)) && statSync(src).isDirectory()
			} catch {
				hasSrc = false
			}
			return [`${name}/=lib/${name}/${hasSrc ? 'src/' : ''}`]
		})
}

/**
 * Reads Solidity import remappings for a Foundry project: automatic `lib/<name>` remappings, then
 * `[profile.default]` remappings from `foundry.toml`, then `remappings.txt`. Later entries win for the same
 * prefix. `foundry.toml`, `remappings.txt`, and `lib/` must resolve inside `projectRoot`, even through symlinks.
 *
 * @param {string} projectRoot - Real project directory, already validated by `resolveProjectRoot`.
 * @returns {string[]} Remappings such as `@openzeppelin/=lib/openzeppelin-contracts/`.
 *
 * @example
 * ```js
 * import { loadProjectRemappings } from './loadProjectRemappings.js'
 *
 * loadProjectRemappings('/work/my-foundry-project')
 * // ['forge-std/=lib/forge-std/src/']
 * ```
 */
export const loadProjectRemappings = (projectRoot) => {
	const fromToml = parseFoundryToml(readInside(projectRoot, 'foundry.toml'))
	const fromTxt = readInside(projectRoot, 'remappings.txt')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith('#'))
	return [...libRemappings(projectRoot), ...fromToml, ...fromTxt]
}
