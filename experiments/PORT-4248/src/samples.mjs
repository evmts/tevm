import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const executable = new Set(['ts', 'typescript', 'js', 'javascript'])
const walk = (dir) =>
	readdirSync(dir)
		.sort()
		.flatMap((name) => {
			const path = join(dir, name)
			return statSync(path).isDirectory() ? walk(path) : [path]
		})

/** Every executable fence below `pagesDir`, with stable ids of the form `guides/forking#1`. */
export const collectSamples = (pagesDir) =>
	walk(pagesDir)
		.filter((path) => path.endsWith('.mdx'))
		.flatMap((path) => {
			const page = relative(pagesDir, path).replace(/\.mdx$/, '')
			return [...readFileSync(path, 'utf8').matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm)]
				.filter((m) => executable.has(m[1].trim().split(/\s+/)[0]))
				.map((m, index) => ({ id: `${page}#${index + 1}`, page, code: m[2] }))
		})
