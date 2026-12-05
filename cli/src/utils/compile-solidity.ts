import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import type { Abi } from 'viem'
import { loadProjectTool } from './project-tool.js'
import { solidityFiles } from './solidity-files.js'

type Bytecode = { object?: string }
type Contract = { abi?: Abi; evm?: { bytecode?: Bytecode; deployedBytecode?: Bytecode } }
type CompilerOutput = {
	errors?: { severity?: string; formattedMessage?: string; message?: string }[]
	contracts?: Record<string, Record<string, Contract>>
}

function writeArtifacts(cwd: string, contractsByFile: NonNullable<CompilerOutput['contracts']>): string[] {
	const directory = join(cwd, 'artifacts')
	mkdirSync(directory, { recursive: true })
	const artifacts: string[] = []
	for (const [sourceName, contracts] of Object.entries(contractsByFile)) {
		for (const [contractName, contract] of Object.entries(contracts)) {
			const file = join(directory, `${contractName}.json`)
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

function runCompiler(cwd: string, sources: Record<string, { content: string }>, optimize: boolean) {
	const { tool: compiler } = loadProjectTool<{ compile: (input: string) => string }>(cwd, 'solc')
	const input = {
		language: 'Solidity',
		sources,
		settings: {
			optimizer: { enabled: optimize, runs: 200 },
			outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode'] } },
		},
	}
	const output = JSON.parse(compiler.compile(JSON.stringify(input))) as CompilerOutput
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
	const { contracts, errors } = runCompiler(cwd, { [sourceName]: { content: readFileSync(sourcePath, 'utf8') } }, false)
	if (errors.length) throw new Error(errors.join('\n'))
	const sourceContracts = contracts[sourceName] ?? {}
	const contractName = name ?? Object.keys(sourceContracts)[0]
	const artifact = contractName ? sourceContracts[contractName] : undefined
	if (!contractName || !artifact) throw new Error(`No compiled contract found in ${source}`)
	return { contractName, abi: artifact.abi ?? [], bytecode: `0x${artifact.evm?.bytecode?.object ?? ''}` as const }
}
