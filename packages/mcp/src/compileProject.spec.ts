import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compileSolidity } from './compileSolidity.js'
import { createImportResolver } from './createImportResolver.js'
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'
import { isInsideRoot } from './isInsideRoot.js'
import { loadProjectRemappings } from './loadProjectRemappings.js'
import { resolveProjectRoot } from './resolveProjectRoot.js'

const pragma = '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\n'

describe('multi-file and Foundry project compilation', () => {
	const sessions = createSessionManager()
	let workspace = ''
	let root = ''
	let allowed = { allowedProjectRoots: [] as string[] }
	const write = (path: string, content: string) => {
		mkdirSync(dirname(path), { recursive: true })
		writeFileSync(path, content)
	}

	beforeAll(() => {
		workspace = realpathSync(mkdtempSync(join(tmpdir(), 'tevm-mcp-compile-')))
		root = join(workspace, 'project')
		allowed = { allowedProjectRoots: [workspace] }
		write(
			join(root, 'foundry.toml'),
			'[profile.ci]\nremappings = ["@ci/=lib/ci/"]\n\n[profile.default]\nsrc = "src"\nremappings = [\n  "@math/=lib/math/src/",\n  \'@unused/=lib/unused/\',\n]\n\n[profile.lite]\nremappings = ["@lite/=lib/lite/"]\n',
		)
		write(join(root, 'remappings.txt'), '# comment\n\n@shapes/=lib/shapes/\n')
		write(
			join(root, 'lib/math/src/Math.sol'),
			`${pragma}library MathLib { function twice(uint256 x) internal pure returns (uint256) { return x * 2; } }\n`,
		)
		write(join(root, 'lib/shapes/Square.sol'), `${pragma}contract Square { uint256 public side = 3; }\n`)
		write(join(root, 'lib/forge-std/src/Test.sol'), `${pragma}contract Test { bool public IS_TEST = true; }\n`)
		write(
			join(root, 'node_modules/@pkg/Base.sol'),
			`${pragma}contract Base { function base() external pure returns (uint256) { return 1; } }\n`,
		)
		write(join(root, 'src/Local.sol'), `${pragma}contract Local {}\n`)
		write(join(root, '..dots.sol'), `${pragma}contract Dots {}\n`)
		write(join(root, '.env'), 'SECRET_KEY=hunter2\n')
		symlinkSync(join(root, '.env'), join(root, 'src/Env.sol'))
		write(join(workspace, 'Secret.sol'), `${pragma}contract Secret {}\n`)
		write(join(workspace, 'outside/src/Out.sol'), `${pragma}contract Out {}\n`)
		symlinkSync(join(workspace, 'Secret.sol'), join(root, 'src/Linked.sol'))
		symlinkSync(join(workspace, 'outside'), join(root, 'lib/outside'))
	})
	afterAll(async () => {
		rmSync(workspace, { recursive: true, force: true })
		await sessions.closeAll()
	})

	it('reads lib auto-remappings, [profile.default] foundry.toml remappings, and remappings.txt', () => {
		expect(loadProjectRemappings(root)).toEqual([
			'forge-std/=lib/forge-std/src/',
			'math/=lib/math/src/',
			'shapes/=lib/shapes/',
			'@math/=lib/math/src/',
			'@unused/=lib/unused/',
			'@shapes/=lib/shapes/',
		])
		expect(loadProjectRemappings(workspace)).toEqual([])
		write(join(workspace, 'bare/foundry.toml'), '[profile.default]\nsrc = "src"\n')
		expect(loadProjectRemappings(join(workspace, 'bare'))).toEqual([])
		write(join(workspace, 'other/foundry.toml'), '[profile.ci]\nremappings = ["@ci/=lib/ci/"]\n')
		expect(loadProjectRemappings(join(workspace, 'other'))).toEqual([])
	})

	it('refuses foundry.toml and remappings.txt that symlink outside projectRoot', () => {
		write(join(workspace, 'passwd'), 'root:x:0:0\n')
		for (const name of ['foundry.toml', 'remappings.txt']) {
			const project = join(workspace, `linked-${name}`)
			mkdirSync(project, { recursive: true })
			symlinkSync(join(workspace, 'passwd'), join(project, name))
			expect(() => loadProjectRemappings(project)).toThrow(`${name} resolves outside projectRoot`)
		}
	})

	it('chooses the first deployable primary contract without changing explicit selection', () => {
		const source = `${pragma}interface IToken {} abstract contract A {} contract Z {} contract Token {}`
		expect(compileSolidity({ source }).contractName).toBe('Token')
		expect(compileSolidity({ source, contractName: 'Z' }).contractName).toBe('Z')
		expect(() => compileSolidity({ source, contractName: 'IToken' })).toThrow(/has no deployable bytecode/)
		expect(() => compileSolidity({ source: 'interface IToken {}' })).toThrow(/has no deployable bytecode/)
	})

	it('skips contracts requiring unresolved library addresses during automatic selection', () => {
		const source = `${pragma}
			library X { function get() external pure returns (uint256) { return 1; } }
			contract A { function read() external pure returns (uint256) { return X.get(); } }
			contract B {}
		`
		expect(compileSolidity({ source }).contractName).toBe('B')
		expect(() => compileSolidity({ source, contractName: 'A' })).toThrow(/requires external library linking/)
	})

	it('compiles multi-file sources with relative imports and qualified contract names', () => {
		const sources = {
			'src/Token.sol': `${pragma}import "./lib/Owned.sol";\ncontract Token is Owned { uint256 public supply = 5; }\n`,
			'src/lib/Owned.sol': `${pragma}contract Owned { address public owner = msg.sender; }\n`,
		}
		const token = compileSolidity({ sources })
		expect(token).toMatchObject({ contractName: 'Token', sourceName: 'src/Token.sol' })
		expect(token.abi.map((item) => item['name'])).toEqual(expect.arrayContaining(['owner', 'supply']))
		expect(compileSolidity({ sources, contractName: 'src/lib/Owned.sol:Owned' }).sourceName).toBe('src/lib/Owned.sol')
		expect(compileSolidity({ sources, contractName: 'Owned' }).sourceName).toBe('src/lib/Owned.sol')
		expect(() => compileSolidity({ sources, contractName: 'src/Token.sol:Owned' })).toThrow(
			/Available contracts: src\/Token.sol:Token, src\/lib\/Owned.sol:Owned/,
		)
		expect(() => compileSolidity({ source: 'contract A {}', sources: { 'Contract.sol': 'contract B {}' } })).toThrow(
			/must not contain "Contract.sol" when source is set/,
		)
	})

	it('resolves Foundry remappings, lib auto-remappings, node_modules, and explicit remappings', async () => {
		const source = `${pragma}import "@math/Math.sol";\nimport "@shapes/Square.sol";\nimport "@pkg/Base.sol";\nimport "dep/Local.sol";\nimport "forge-std/Test.sol";\ncontract App is Base { function run() external pure returns (uint256) { return MathLib.twice(21); } }\n`
		const args = { source, contractName: 'App', projectRoot: root, remappings: ['dep/=src/'] }
		const artifact: any = await executeTool('evm_compile_solidity', args, sessions, allowed)
		expect(artifact.contractName).toBe('App')
		const square: any = await executeTool(
			'evm_compile_solidity',
			{ ...args, contractName: 'Square' },
			sessions,
			allowed,
		)
		expect(square.sourceName).toBe('lib/shapes/Square.sol')
		await expect(
			executeTool('evm_compile_solidity', { ...args, remappings: ['not a remapping'] }, sessions, allowed),
		).rejects.toThrow()
		expect(() =>
			compileSolidity({ source: `${pragma}import "outside/Out.sol";\ncontract A {}`, projectRoot: root }, allowed),
		).toThrow(/"outside\/Out.sol" was not found under projectRoot/)
	})

	it('rejects imports that escape projectRoot directly, absolutely, or through a symlink', () => {
		const compile = (importPath: string) =>
			compileSolidity(
				{ source: `${pragma}import "${importPath}";\ncontract A {}\n`, projectRoot: root, remappings: ['escape/=../'] },
				allowed,
			)
		// solc clamps "../" above the source root, so this reaches the resolver as "Secret.sol" inside the root.
		expect(() => compile('../Secret.sol')).toThrow(/"Secret.sol" was not found under projectRoot/)
		expect(() => compile('escape/Secret.sol')).toThrow(/outside projectRoot/)
		expect(() => compile(join(workspace, 'Secret.sol'))).toThrow(/outside projectRoot/)
		expect(() => compile('src/Linked.sol')).toThrow(/outside projectRoot/)
		expect(() => compile('src/Missing.sol')).toThrow(/was not found under projectRoot/)
		expect(() => compile('src.sol')).toThrow(/was not found under projectRoot/)
		const resolve = createImportResolver(root)
		expect(resolve('../../etc/passwd.sol')).toEqual({
			error: 'Import "../../etc/passwd.sol" resolves outside projectRoot',
		})
		expect(resolve('src/Local.sol')).toHaveProperty('contents')
		expect(resolve('..dots.sol')).toHaveProperty('contents')
		expect(isInsideRoot('/a/b', '/a/b/..c')).toBe(true)
		expect(isInsideRoot('/a/b', '/a')).toBe(false)
	})

	it('never reads non-.sol files such as .env, directly or through a .sol symlink', () => {
		const compile = (importPath: string) => () =>
			compileSolidity({ source: `${pragma}import "${importPath}";\ncontract A {}\n`, projectRoot: root }, allowed)
		expect(compile('.env')).toThrow(/Import ".env" is not a .sol file/)
		expect(compile('src/Env.sol')).toThrow(/Import "src\/Env.sol" is not a .sol file/)
		expect(compile('remappings.txt')).toThrow(/is not a .sol file/)
		for (const path of ['.env', 'src/Env.sol']) {
			try {
				compile(path)()
			} catch (error) {
				expect(String(error)).not.toContain('hunter2')
			}
		}
	})

	it('refuses a projectRoot outside the allowed roots, including "/"', async () => {
		const source = `${pragma}import "etc/hosts.sol";\ncontract A {}\n`
		expect(() => compileSolidity({ source, projectRoot: '/' })).toThrow(/outside the allowed project roots/)
		expect(() => compileSolidity({ source, projectRoot: root })).toThrow(/outside the allowed project roots/)
		await expect(executeTool('evm_compile_solidity', { source, projectRoot: '/' }, sessions)).rejects.toThrow(
			/outside the allowed project roots/,
		)
		await expect(executeTool('evm_compile_solidity', { source, projectRoot: '/' }, sessions, allowed)).rejects.toThrow(
			/outside the allowed project roots/,
		)
		expect(() => resolveProjectRoot(root, ['relative', join(workspace, 'missing')])).toThrow(/outside the allowed/)
		expect(resolveProjectRoot(root, [root])).toBe(root)
	})

	it('validates projectRoot and reports imports without one', () => {
		expect(() => compileSolidity({ source: 'contract A {}', projectRoot: 'relative/dir' })).toThrow(/absolute path/)
		expect(() =>
			compileSolidity({ source: 'contract A {}', projectRoot: join(root, 'foundry.toml') }, allowed),
		).toThrow(/not a directory/)
		expect(() => compileSolidity({ source: 'contract A {}', projectRoot: join(root, 'foundry.toml') })).toThrow(
			/outside the allowed project roots/,
		)
		expect(() => compileSolidity({ source: `${pragma}import "./Missing.sol";\ncontract A {}` })).toThrow(
			/is not in sources; pass it or set projectRoot/,
		)
		expect(() => compileSolidity({})).toThrow(/Provide source or sources/)
		expect(() => compileSolidity({ sources: { 'Empty.sol': pragma } })).toThrow(/produced no contracts/)
	})
})
