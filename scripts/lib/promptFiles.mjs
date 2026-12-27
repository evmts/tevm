import { readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Select original Markdown prompts, leaving previously generated enhancements out of future runs.
 * @param {string} directory
 * @returns {string[]}
 */
export function listPromptFiles(directory) {
	return readdirSync(directory, { withFileTypes: true })
		.filter((file) => file.isFile() && file.name.endsWith('.md') && !file.name.endsWith('-enhanced.md'))
		.map((file) => join(directory, file.name))
}
