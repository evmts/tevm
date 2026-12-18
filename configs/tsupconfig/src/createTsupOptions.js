import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { targets } from './targets.js'

/**
 * Creates tsup options from params while forwarding any additional tsup options (`external`, `noExternal`, etc.).
 * @param {Omit<import('tsup').Options, 'target'> & {
 *   entry?: Array<string>
 *   outDir?: string
 *   target?: import('./targets.js').Target
 *   format?: Array<'cjs' | 'esm'>
 * }} [options]
 * @returns {import('tsup').Options}
 */
export const createTsUpOptions = ({
	entry = ['src/index.js'],
	outDir = 'dist',
	target = 'js',
	format = ['cjs', 'esm'],
	...rest
} = {}) => {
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
