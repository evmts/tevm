import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const EXECUTED = new Set(['ts', 'typescript'])

/** @param {string} directory @returns {string[]} every .mdx file below `directory`, sorted */
export const collectPages = (directory) =>
	readdirSync(directory)
		.sort()
		.flatMap((name) => {
			const entry = join(directory, name)
			return statSync(entry).isDirectory() ? collectPages(entry) : [entry]
		})
		.filter((entry) => entry.endsWith('.mdx'))

/** Same fence grammar as sites/core/scripts/verify-samples.mjs. */
export const fences = (source) =>
	[...source.matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm)].map((match) => ({
		language: match[1].trim().split(/\s+/)[0],
		code: match[2],
	}))

/** @param {string} pagesDir @returns {{ id: string, page: string, code: string }[]} */
export const extractSamples = (pagesDir) =>
	collectPages(pagesDir).flatMap((file) => {
		const page = relative(pagesDir, file).replace(/\.mdx$/, '')
		return fences(readFileSync(file, 'utf8'))
			.filter(({ language }) => EXECUTED.has(language))
			.map(({ code }, index) => ({ id: `${page}#${index + 1}`, page, code }))
	})
