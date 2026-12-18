import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Abi } from 'viem'
import { loadProjectTool } from './project-tool.js'
import { solidityFiles } from './solidity-files.js'

type Bytecode = { object?: string }
type Contract = { abi?: Abi; evm?: { bytecode?: Bytecode; deployedBytecode?: Bytecode } }
type CompilerOutput = {
	errors?: { severity?: string; formattedMessage?: string; message?: string }[]
	contracts?: Record<string, Record<string, Contract>>
}
type SolcCompiler = {
	compile: (
		input: string,
		callbacks?: { import?: (importPath: string) => { contents: string } | { error: string } },
	) => string
}

function isWithinRoots(candidatePath: string, realRoots: string[]): boolean {
	try {
		const realCandidate = realpathSync(candidatePath)
		return realRoots.some((root) => realCandidate === root || realCandidate.startsWith(`${root}${sep}`))
	} catch {
		return false
	}
}

function loadRemappings(cwd: string): Array<[string, string]> {
	const file = join(cwd, 'remappings.txt')
	if (!existsSync(file)) {
		return []
	}
	try {
		return readFileSync(file, 'utf8')
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line.length > 0 && !line.startsWith('#'))
			.map((line) => {
				const eq = line.indexOf('=')
				return eq > 0 ? ([line.slice(0, eq), line.slice(eq + 1)] as [string, string]) : null
			})
			.filter((entry): entry is [string, string] => entry !== null)
			.sort((a, b) => b[0].length - a[0].length)
	} catch {
		return []
	}
}

function createSolcImportCallback(cwd: string, extraRoots: string[]) {
	const realRoots = [cwd, ...extraRoots].filter((dir) => existsSync(dir)).map((dir) => realpathSync(dir))
	const remappings = loadRemappings(cwd)

	return (importPath: string): { contents: string } | { error: string } => {
		if (!importPath || isAbsolute(importPath) || importPath.includes('\0')) {
			return { error: `Disallowed Solidity import path: ${importPath}` }
		}
		const candidates: string[] = []
		for (const [prefix, target] of remappings) {
			if (importPath.startsWith(prefix)) {
				candidates.push(resolve(cwd, target, importPath.slice(prefix.length)))
			}
		}
		for (const root of extraRoots) {
			candidates.push(resolve(root, importPath))
		}
		candidates.push(
			resolve(cwd, importPath),
			resolve(cwd, 'src', importPath),
			resolve(cwd, 'node_modules', importPath),
			resolve(cwd, 'lib', importPath),
		)

		for (const candidate of candidates) {
			if (statSync(candidate, { throwIfNoEntry: false })?.isFile() === true && isWithinRoots(candidate, realRoots)) {
				return { contents: readFileSync(candidate, 'utf8') }
			}
		}
		return { error: `File not found or outside allowed project roots: ${importPath}` }
	}
}

function writeArtifacts(cwd: string, contractsByFile: NonNullable<CompilerOutput['contracts']>): string[] {
	const directory = join(cwd, 'artifacts')
	mkdirSync(directory, { recursive: true })

	const nameCounts = new Map<string, number>()
	for (const contracts of Object.values(contractsByFile)) {
		for (const contractName of Object.keys(contracts)) {
			nameCounts.set(contractName, (nameCounts.get(contractName) ?? 0) + 1)
		}
	}

	const artifacts: string[] = []
	for (const [sourceName, contracts] of Object.entries(contractsByFile)) {
		for (const [contractName, contract] of Object.entries(contracts)) {
			const hasCollision = (nameCounts.get(contractName) ?? 0) > 1
			const file = hasCollision
				? join(directory, sourceName, `${contractName}.json`)
				: join(directory, `${contractName}.json`)
			mkdirSync(dirname(file), { recursive: true })
			const artifact = {
				contractName,
				sourceName,
				abi: contract.abi ?? [],
				bytecode: `0x${contract.evm?.bytecode?.object ?? ''}`,
				deployedBytecode: `0x${contract.evm?.deployedBytecode?.object ?? ''}`,
			}
			writeFileSync(file, `${JSON.stringify(artifact, null, 2)}\n`)
			artifacts.push(relative(cwd, file))
		}
	}
	return artifacts
}

function runCompiler(
	cwd: string,
	sources: Record<string, { content: string }>,
	optimize: boolean,
	extraRoots: string[] = [],
) {
	const { tool: compiler } = loadProjectTool<SolcCompiler>(cwd, 'solc')
	const input = {
		language: 'Solidity',
		sources,
		settings: {
			optimizer: { enabled: optimize, runs: 200 },
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode'] } },
		},
	}
	const output = JSON.parse(
		compiler.compile(JSON.stringify(input), { import: createSolcImportCallback(cwd, extraRoots) }),
	) as CompilerOutput
	const errors = (output.errors ?? [])
		.filter((error) => error.severity === 'error')
		.map((error) => error.formattedMessage ?? error.message ?? String(error))
	return { errors, contracts: output.contracts ?? {} }
}

/** Compile the project's Solidity sources with its local solc and write JSON artifacts. */
export function compileSolidity(cwd: string, optimize: boolean) {
	const files = solidityFiles(cwd, ['src/**/*.sol'])
	if (files.length === 0) throw new Error('No Solidity files found under src/**/*.sol')
	const sources = Object.fromEntries(files.map((file) => [file, { content: readFileSync(join(cwd, file), 'utf8') }]))
	const { errors, contracts } = runCompiler(cwd, sources, optimize)
	return { errors, artifacts: errors.length ? [] : writeArtifacts(cwd, contracts) }
}

/** Compile a single Solidity source using the invoking project's compiler. */
export function compileSoliditySource(cwd: string, source: string, name?: string) {
	const sourcePath = resolve(cwd, source)
	const sourceName = basename(sourcePath)
	const { contracts, errors } = runCompiler(
		cwd,
		{ [sourceName]: { content: readFileSync(sourcePath, 'utf8') } },
		false,
		[dirname(sourcePath)],
	)
	if (errors.length) throw new Error(errors.join('\n'))
	const sourceContracts = contracts[sourceName] ?? {}
	const contractNames = Object.keys(sourceContracts)
	const deployableName = contractNames.find((key) => {
		const bytecode = sourceContracts[key]?.evm?.bytecode?.object
		return typeof bytecode === 'string' && bytecode.length > 0
	})
	const contractName = name ?? deployableName ?? contractNames[0]
	const artifact = contractName ? sourceContracts[contractName] : undefined
	if (!contractName || !artifact) throw new Error(`No compiled contract found in ${source}`)
	return { contractName, abi: artifact.abi ?? [], bytecode: `0x${artifact.evm?.bytecode?.object ?? ''}` as const }
}
