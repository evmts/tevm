import { globSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'

/** Find Solidity files matching the project's includes and optional name filter. */
export function solidityFiles(cwd: string, includes: string[], name?: string): string[] {
	const patterns = includes.map((pattern) => pattern.trim()).filter(Boolean)
	const namePattern = name?.includes('*') ? name : `*${name ?? ''}*`
	const source = namePattern
		.split('*')
		.map((part) => part.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&'))
		.join('.*')
	const matchesName = new RegExp(`^${source}$`)
	return globSync(patterns, { cwd })
		.filter((file) => matchesName.test(basename(file)) && statSync(resolve(cwd, file)).isFile())
		.sort()
}
