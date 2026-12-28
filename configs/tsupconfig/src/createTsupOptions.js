import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { targets } from './targets.js'

/**
 * Creates tsup options for the current package and forwards extra options such as `external` and `noExternal`.
 * Choose the `js` (default), `browser`, or `node` preset with `target`.
 * @param {Omit<import('tsup').Options, 'target'> & {
 *   entry?: Array<string>
 *   outDir?: string
 *   target?: import('./targets.js').Target
 *   format?: Array<'cjs' | 'esm'>
 * }} [options] Defaults to bundling `src/index.js` into `dist/` in both CommonJS and ESM formats.
 * @returns {import('tsup').Options} The preset with the caller's overrides.
 * @throws {TypeError} If the target is not a supported preset name.
 */
export const createTsUpOptions = ({
	entry = ['src/index.js'],
	outDir = 'dist',
	target = 'js',
	format = ['cjs', 'esm'],
	...rest
} = {}) => {
	if (typeof target !== 'string' || !Object.hasOwn(targets, target)) {
		throw new TypeError(`Unknown tsup preset target. Expected one of ${Object.keys(targets).join(', ')}.`)
	}
	const { name } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8'))

	return {
		name,
		entry,
		outDir,
		target: targets[target],
		format,
		splitting: false,
		treeshake: true,
		sourcemap: true,
		clean: false,
		skipNodeModulesBundle: true,
		...rest,
	}
}
