import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileSolidity, compileSoliditySource } from './compile-solidity.js'
import { generateSolidity } from './generate-solidity.js'
import { resolveProjectTsc } from './project-tool.js'
import { solidityFiles } from './solidity-files.js'

const source = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
	uint256 public value;
	function increment() external { value++; }
}
`

const projectTools = ['solc', '@tevm/base-bundler', '@tevm/bundler-cache', '@tevm/config']

describe('project-local Solidity toolchain', () => {
	let cwd: string

	beforeEach(() => {
		cwd = mkdtempSync(join(tmpdir(), 'tevm-solidity-'))
		mkdirSync(join(cwd, 'src', 'nested'), { recursive: true })
		writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'contract-fixture', private: true }))
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		rmSync(cwd, { recursive: true, force: true })
	})

	function installTools() {
		for (const tool of projectTools) {
			const target = join(cwd, 'node_modules', tool)
			mkdirSync(join(target, '..'), { recursive: true })
			const actual = fileURLToPath(new URL(`../../node_modules/${tool}`, import.meta.url))
			symlinkSync(actual, target, 'junction')
		}
	}

	it('finds nested Solidity files once and sorts overlapping include patterns', () => {
		writeFileSync(join(cwd, 'src', 'Counter.sol'), source)
		writeFileSync(join(cwd, 'src', 'nested', 'Second.sol'), source)
		mkdirSync(join(cwd, 'src', 'Directory.sol'))
		writeFileSync(join(cwd, 'src', 'NonContract.txt'), '')
		expect(solidityFiles(cwd, ['src/**/*.sol', ' src/*.sol ', ''])).toEqual([
			join('src', 'Counter.sol'),
			join('src', 'nested', 'Second.sol'),
		])
	})

	it('treats dots literally when matching a contract name', () => {
		writeFileSync(join(cwd, 'src', 'Counter.s.sol'), source)
		writeFileSync(join(cwd, 'src', 'Counter-s.sol'), source)
		expect(solidityFiles(cwd, ['src/**/*.sol'], '*Counter.s.sol')).toEqual([join('src', 'Counter.s.sol')])
		expect(solidityFiles(cwd, ['src/**/*.sol'], 'Counter')).toHaveLength(2)
		expect(solidityFiles(cwd, ['src/**/*.sol'], 'Missing')).toEqual([])
	})

	it('describes the project dependency required for compilation', () => {
		expect(() => compileSolidity(cwd, false)).toThrow('No Solidity files found under src/**/*.sol')
		writeFileSync(join(cwd, 'src', 'Counter.sol'), source)
		expect(() => compileSolidity(cwd, false)).toThrow('Install solc in the project devDependencies')
	})

	it('compiles an external Solidity source with the invoking project compiler', ({ onTestFinished }) => {
		const external = mkdtempSync(join(tmpdir(), 'tevm-solidity-source-'))
		onTestFinished(() => rmSync(external, { recursive: true, force: true }))
		const file = join(external, 'Counter.sol')
		writeFileSync(file, source)
		expect(() => compileSoliditySource(cwd, file)).toThrow('Install solc in the project devDependencies')
		installTools()
		expect(compileSoliditySource(cwd, file)).toMatchObject({
			contractName: 'Counter',
			abi: expect.arrayContaining([expect.objectContaining({ name: 'increment' })]),
			bytecode: expect.stringMatching(/^0x[0-9a-f]+$/),
		})
	}, 30_000)

	it('resolves TypeScript from the invoking directory or selected config', () => {
		const workspace = join(cwd, 'src', 'nested')
		const installed = join(workspace, 'node_modules', 'typescript')
		const actual = fileURLToPath(new URL('../../node_modules/typescript', import.meta.url))
		mkdirSync(join(workspace, 'node_modules'))
		symlinkSync(actual, installed, 'junction')
		writeFileSync(join(workspace, 'tsconfig.cli.json'), '{}')
		const executable = realpathSync(join(installed, 'bin', 'tsc'))

		expect(() => resolveProjectTsc(cwd)).toThrow('Install typescript in the project devDependencies')
		expect(resolveProjectTsc(workspace)).toBe(executable)
		expect(resolveProjectTsc(cwd, 'src/nested')).toBe(executable)
		expect(resolveProjectTsc(cwd, 'src/nested/tsconfig.cli.json')).toBe(executable)
	})

	it('compiles compatible contracts and relative imports with real solc', () => {
		installTools()
		writeFileSync(join(cwd, 'src', 'Counter.sol'), source)
		writeFileSync(
			join(cwd, 'src', 'nested', 'Child.sol'),
			`pragma solidity ^0.8.20;
import '../Counter.sol';
contract Child is Counter {}`,
		)
		const { errors, artifacts } = compileSolidity(cwd, true)
		expect(errors).toEqual([])
		expect(artifacts).toEqual([join('artifacts', 'Counter.json'), join('artifacts', 'Child.json')])
		const child = JSON.parse(readFileSync(join(cwd, 'artifacts', 'Child.json'), 'utf8'))
		expect(child).toMatchObject({
			contractName: 'Child',
			sourceName: join('src', 'nested', 'Child.sol'),
			abi: expect.arrayContaining([expect.objectContaining({ name: 'increment', type: 'function' })]),
			bytecode: expect.stringMatching(/^0x[0-9a-f]+$/),
			deployedBytecode: expect.stringMatching(/^0x[0-9a-f]+$/),
		})
	}, 30_000)

	it('returns compiler diagnostics without creating artifacts for invalid Solidity', () => {
		installTools()
		writeFileSync(join(cwd, 'src', 'Invalid.sol'), 'pragma solidity ^0.8.20; contract Invalid {')
		const result = compileSolidity(cwd, false)
		expect(result.artifacts).toEqual([])
		expect(result.errors[0]).toContain('ParserError:')
	}, 30_000)

	it('identifies missing codegen tools only after finding matching sources', async () => {
		const options = { dir: cwd, include: 'src/**/*.sol', force: false, verbose: false }
		await expect(generateSolidity(options, 'Counter')).rejects.toThrow('and name "Counter"')
		writeFileSync(join(cwd, 'src', 'Counter.sol'), source)
		await expect(generateSolidity(options, 'Counter')).rejects.toThrow('Install @tevm/base-bundler in the project')
	})

	it('generates typed sources, protects prior output, and permits explicit replacement', async () => {
		installTools()
		vi.stubEnv('TEVM_JSON', 'true')
		writeFileSync(join(cwd, 'tevm.config.json'), '{}')
		writeFileSync(join(cwd, 'src', 'Counter.sol'), source)
		const options = { dir: cwd, include: 'src/**/*.sol', output: 'generated', force: false, verbose: false }
		const progress: string[] = []
		const output = join(cwd, 'generated', 'Counter.sol.ts')
		await expect(generateSolidity(options, 'Counter', (message) => progress.push(message))).resolves.toEqual({
			success: true,
			files: [output],
			errors: [],
		})
		expect(progress).toEqual([expect.stringContaining('Counter.sol')])
		expect(readFileSync(output, 'utf8')).toContain('createContract')

		writeFileSync(output, '// existing output')
		await expect(generateSolidity(options, 'Counter')).resolves.toEqual({
			success: false,
			files: [],
			errors: [expect.stringContaining('Use --force to overwrite.')],
		})
		expect(readFileSync(output, 'utf8')).toBe('// existing output')
		await expect(generateSolidity({ ...options, force: true }, 'Counter')).resolves.toMatchObject({ success: true })
		expect(readFileSync(output, 'utf8')).toContain('createContract')
	}, 30_000)
})
