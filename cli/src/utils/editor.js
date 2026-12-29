/**
 * Utilities for handling interactive editor functionality
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { generateTemplates } from './templates.js'

/**
 * Parse an editor command string while preserving binary paths containing spaces.
 * @param {string} editor
 * @returns {{ command: string, args: string[] }}
 */
function parseEditorCommand(editor) {
	const trimmed = editor.trim()
	if (!trimmed) {
		return { command: os.platform() === 'win32' ? 'notepad' : 'vim', args: [] }
	}
	if (fs.existsSync(trimmed)) {
		return { command: trimmed, args: [] }
	}
	const parts = []
	let current = ''
	let quote = ''
	for (let i = 0; i < trimmed.length; i++) {
		const ch = trimmed[i]
		if (quote) {
			if (ch === quote) {
				quote = ''
			} else {
				current += ch
			}
		} else if (ch === '"' || ch === "'") {
			quote = ch
		} else if (/\s/.test(ch ?? '')) {
			if (current.length > 0) {
				parts.push(current)
				current = ''
			}
		} else {
			current += ch
		}
	}
	if (current.length > 0) {
		parts.push(current)
	}
	return {
		command: parts[0] || (os.platform() === 'win32' ? 'notepad' : 'vim'),
		args: parts.slice(1),
	}
}

/**
 * Creates a TypeScript project for interactive editing
 * @param {string} actionName - The name of the action being executed
 * @param {Record<string, unknown>} options - The options for the action
 * @param {(options: Record<string, unknown>) => unknown | Promise<unknown>} createParams - Function to create params from options
 * @returns {Promise<string>} - The path to the created project directory
 */
export async function createEditorProject(actionName, options, createParams) {
	const safeAction = actionName.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'action'
	const templates = generateTemplates(actionName, options, await createParams(options))
	const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), `tevm-${safeAction}-`))

	const filesToWrite = {
		'package.json': templates.packageJson,
		'script.ts': templates.scriptTemplate,
		'tsconfig.json': templates.tsconfigTemplate,
		'README.md': templates.readmeContent,
	}

	for (const [filename, content] of Object.entries(filesToWrite)) {
		fs.writeFileSync(path.join(projectDir, filename), content, 'utf8')
	}

	// Link the installed host packages instead of installing a registry engine.
	const require = createRequire(import.meta.url)
	for (const name of ['@tevm/memory-client', '@tevm/common', 'viem']) {
		const source = path.dirname(require.resolve(`${name}/package.json`))
		const destination = path.join(projectDir, 'node_modules', name)
		fs.mkdirSync(path.dirname(destination), { recursive: true })
		fs.symlinkSync(source, destination, 'dir')
	}
	fs.writeFileSync(path.join(projectDir, '.ready'), 'Using the installed native host', 'utf8')

	return projectDir
}

/**
 * Opens a file in the user's preferred editor
 * @param {string} projectDir - The project directory
 * @returns {Promise<number>} - The exit code from the editor
 */
export async function openEditor(projectDir) {
	const scriptPath = path.join(projectDir, 'script.ts')
	const editor =
		import.meta.env?.['EDITOR'] ||
		import.meta.env?.['VISUAL'] ||
		process.env['EDITOR'] ||
		process.env['VISUAL'] ||
		(os.platform() === 'win32' ? 'notepad' : 'vim')

	const { command, args } = parseEditorCommand(editor)
	process.stderr.write(`Opening ${scriptPath} with ${command}...\n`)

	return new Promise((resolve) => {
		const editorProcess = spawn(command, [...args, scriptPath], {
			stdio: 'inherit',
		})
		editorProcess.once('close', (code) => {
			resolve(code ?? 0)
		})
		editorProcess.once('error', (err) => {
			process.stderr.write(`Failed to start editor: ${err.message}\n`)
			resolve(1)
		})
	})
}

/**
 * Executes a TypeScript file using Node's native TypeScript execution and returns the result
 * @param {string} projectDir - The project directory
 * @returns {Promise<unknown>} - The result of the execution
 */
export async function executeTsFile(projectDir) {
	const scriptPath = path.join(projectDir, 'script.ts')

	return new Promise((resolve, reject) => {
		let stdout = ''
		let stderr = ''

		// With NO_COLOR also set, FORCE_COLOR makes Node print a warning to stderr.
		const { FORCE_COLOR: _, ...env } = process.env
		const child = spawn(process.execPath, [scriptPath], {
			cwd: projectDir,
			env,
			stdio: ['ignore', 'pipe', 'pipe'],
		})

		child.stdout.on('data', (data) => {
			stdout += data.toString()
		})
		child.stderr.on('data', (data) => {
			stderr += data.toString()
		})
		child.once('close', (code) => {
			if (code === 0) {
				// A script that catches and logs its own error exits 0 without a result.
				if (!stdout.trim() && stderr.trim()) {
					reject(new Error(`Execution returned no result: ${stderr}`))
					return
				}
				// Node warnings and the user's own logs do not invalidate a result.
				if (stderr) process.stderr.write(stderr)
				try {
					resolve(JSON.parse(stdout.trim()))
				} catch {
					resolve(stdout.trim())
				}
			} else {
				reject(new Error(`Execution failed (code ${code}): ${stderr}`))
			}
		})
		child.once('error', (error) => {
			reject(new Error(`Failed to execute: ${error.message}`))
		})
	})
}

/**
 * Cleans up the temporary project directory
 * @param {string} projectDir - The project directory to clean up
 */
export function cleanupProject(projectDir) {
	try {
		fs.rmSync(projectDir, { recursive: true, force: true })
	} catch (error) {
		process.stderr.write(
			`Failed to clean up project directory: ${error instanceof Error ? error.message : String(error)}\n`,
		)
	}
}
