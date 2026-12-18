import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import type { FileAccessObject } from '@tevm/base-bundler'
import { loadProjectTool } from './project-tool.js'
import { solidityFiles } from './solidity-files.js'

const fileAccess: FileAccessObject = {
	existsSync,
	readFile,
	readFileSync,
	writeFileSync,
	statSync,
	stat,
	mkdirSync,
	mkdir,
	writeFile,
	exists: async (path) => existsSync(path),
}

type Options = { dir: string; include: string; output?: string | undefined; force: boolean; verbose: boolean }
type BundlerModule = typeof import('@tevm/base-bundler')
type BundlerConfig = Parameters<BundlerModule['bundler']>[0] & { cacheDir: string }

const noop = () => undefined
const quietLogger = { debug: noop, error: noop, info: noop, log: noop, warn: noop } as Console

function loadBundler(cwd: string, json: boolean) {
	const {
		tool: { bundler },
	} = loadProjectTool<BundlerModule>(cwd, '@tevm/base-bundler')
	const {
		tool: { createCache },
	} = loadProjectTool<typeof import('@tevm/bundler-cache')>(cwd, '@tevm/bundler-cache')
	const {
		tool: { loadConfig },
		entry,
	} = loadProjectTool<typeof import('@tevm/config')>(cwd, '@tevm/config')
	const { tool: solc } = loadProjectTool<Parameters<typeof bundler>[3]>(cwd, 'solc')
	const effect = createRequire(entry)('effect') as typeof import('effect')
	const configEffect = loadConfig(cwd) as unknown as import('effect').Effect.Effect<BundlerConfig, unknown, never>
	const config = effect.Effect.runSync(
		json
			? effect.Effect.provide(configEffect, effect.Logger.replace(effect.Logger.defaultLogger, effect.Logger.none))
			: configEffect,
	)
	return bundler(
		config,
		json ? quietLogger : console,
		fileAccess,
		solc,
		createCache(config.cacheDir, fileAccess, cwd),
		'tevm/contract',
	)
}

/** Generate typed Solidity modules using the target project's local bundler toolchain. */
export async function generateSolidity(
	options: Options,
	name?: string,
	progress = (message: string) => {
		void message
	},
) {
	const cwd = resolve(options.dir)
	const json = process.env['TEVM_JSON'] === 'true'
	const files = solidityFiles(cwd, options.include.split(','), name)
	if (!files.length)
		throw new Error(`No files found matching the provided patterns${name ? ` and name "${name}"` : ''}`)
	const compiler = loadBundler(cwd, json)

	const basenameCounts = new Map<string, number>()
	for (const file of files) {
		const base = basename(file)
		basenameCounts.set(base, (basenameCounts.get(base) ?? 0) + 1)
	}

	const generated: string[] = []
	const errors: string[] = []
	for (const file of files) {
		const source = resolve(cwd, file)
		const base = basename(file)
		const outputDir = options.output
			? (basenameCounts.get(base) ?? 0) > 1
				? resolve(cwd, options.output, dirname(file))
				: resolve(cwd, options.output)
			: resolve(cwd, dirname(file))
		const output = resolve(outputDir, `${base}.ts`)
		progress(`Processing ${file}`)
		if (!options.force && existsSync(output)) {
			errors.push(`File already exists: ${output}. Use --force to overwrite.`)
			continue
		}
		try {
			const module = await compiler.resolveTsModule(source, cwd, false, true)
			await mkdir(dirname(output), { recursive: true })
			await writeFile(output, module.code, { flag: options.force ? 'w' : 'wx' })
			generated.push(output)
			if (options.verbose && !json) process.stdout.write(`Generated: ${output}\n`)
		} catch (error) {
			errors.push(`Bundler error processing ${file}: ${error instanceof Error ? error.message : String(error)}`)
		}
	}
	return { success: errors.length === 0, files: generated, errors }
}
