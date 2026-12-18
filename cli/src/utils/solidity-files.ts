import { globSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'

/** Linear-time wildcard (`*`) matcher avoiding catastrophic regex backtracking. */
export function matchWildcard(text: string, pattern: string): boolean {
	let textIdx = 0
	let patIdx = 0
	let starIdx = -1
	let matchIdx = 0

	while (textIdx < text.length) {
		if (patIdx < pattern.length && pattern[patIdx] === text[textIdx]) {
			textIdx++
			patIdx++
		} else if (patIdx < pattern.length && pattern[patIdx] === '*') {
			starIdx = patIdx
			matchIdx = textIdx
			patIdx++
		} else if (starIdx !== -1) {
			patIdx = starIdx + 1
			matchIdx++
			textIdx = matchIdx
		} else {
			return false
		}
	}

	while (patIdx < pattern.length && pattern[patIdx] === '*') {
		patIdx++
	}
	return patIdx === pattern.length
}

/** Find unique Solidity files matching the project's includes and optional name filter. */
export function solidityFiles(cwd: string, includes: string[], name?: string): string[] {
	const patterns = includes.map((pattern) => pattern.trim()).filter(Boolean)
	if (patterns.length === 0) {
		return []
	}
	const namePattern = name?.includes('*') ? name : `*${name ?? ''}*`
	const unique = new Set<string>()
	for (const file of globSync(patterns, { cwd })) {
		if (!matchWildcard(basename(file), namePattern)) {
			continue
		}
		if (statSync(resolve(cwd, file), { throwIfNoEntry: false })?.isFile() === true) {
			unique.add(file)
		}
	}
	return [...unique].sort()
}
