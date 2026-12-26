import { existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

function projectSearchPaths(cwd: string) {
	const paths = [cwd]
	let directory = cwd
	while (dirname(directory) !== directory) {
		directory = dirname(directory)
		paths.push(directory)
	}
	return paths
}

function resolveProjectTool(cwd: string, name: string, entry = name): string {
	try {
		const installed = projectSearchPaths(cwd).some((path) => existsSync(join(path, 'node_modules', name)))
		if (!installed) throw new Error(`Cannot find ${name} in the project or its parent directories`)
		return createRequire(join(cwd, 'package.json')).resolve(entry)
	} catch (error) {
		throw new Error(`Install ${name} in the project devDependencies to use this command (pnpm add -D ${name}).`, {
			cause: error,
		})
	}
}

/** Load a build tool from the target project's devDependencies. */
export function loadProjectTool<T>(cwd: string, name: string): { tool: T; entry: string } {
	const entry = resolveProjectTool(cwd, name)
	return { tool: createRequire(join(cwd, 'package.json'))(entry) as T, entry }
}

/** Resolve the TypeScript executable from the selected config's project or the working directory. */
export function resolveProjectTsc(cwd: string, project?: string): string {
	const selected = resolve(cwd, project ?? '.')
	const directory =
		!project || statSync(selected, { throwIfNoEntry: false })?.isDirectory() ? selected : dirname(selected)
	// TypeScript 7 only exports its manifest, not the CLI subpath.
	return join(dirname(resolveProjectTool(directory, 'typescript', 'typescript/package.json')), 'bin', 'tsc')
}
