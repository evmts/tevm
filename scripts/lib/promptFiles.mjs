import { readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Select original Markdown prompts, leaving previously generated enhancements out of future runs.
 * @param {string} directory
 * @returns {string[]}
 */
export function listPromptFiles(directory) {
	const names = new Set(readdirSync(directory, { withFileTypes: true })
		.filter((file) => file.isFile() && file.name.endsWith('.md') && !file.name.endsWith('-enhanced.md'))
		.map((file) => file.name))
	// Older runs replaced the first .md in a filename. Only infer that a
	// mid-name marker is generated if a corresponding source exists.
	return [...names].filter((name) => {
		const first = name.indexOf('.md')
		let prefix = name.slice(0, first)
		while (prefix.endsWith('-enhanced')) {
			prefix = prefix.slice(0, -'-enhanced'.length)
			if (names.has(prefix + name.slice(first))) return false
		}
		return true
	}).map((name) => join(directory, name))
}
