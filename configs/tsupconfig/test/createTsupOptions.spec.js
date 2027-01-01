import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { browser, createTsUpOptions, js, node } from '../src/index.js'

const browserTargets = ['chrome91', 'firefox90', 'edge91', 'safari15', 'ios15', 'opera77']

test('defaults to JavaScript and maps the named presets', () => {
	expect(createTsUpOptions()).toEqual(js)
	expect(js.target).toEqual(browserTargets)
	expect(browser.target).toEqual(browserTargets)
	expect(node.target).toEqual(['node22'])
})

test.for(['es2022', 'toString', ['js']])('rejects unsupported targets such as %j', (target) => {
	const create = () => createTsUpOptions({ target })
	expect(create).toThrow(TypeError)
	expect(create).toThrow(/js, node, browser/)
})

test('forwards tsup options and allows overriding defaults', () => {
	const options = createTsUpOptions({ target: 'node', external: ['viem'], sourcemap: false })
	expect(options).toMatchObject({
		name: '@tevm/tsupconfig',
		target: ['node22'],
		external: ['viem'],
		sourcemap: false,
	})
})

const defaults = {
	name: '@tevm/tsupconfig',
	entry: ['src/index.js'],
	outDir: 'dist',
	format: ['cjs', 'esm'],
	splitting: false,
	treeshake: true,
	sourcemap: true,
	clean: false,
	skipNodeModulesBundle: true,
}

// Each field can be omitted or set to any of its listed values, independently.
const overrides = Object.entries({
	entry: [['src/cli.ts', 'src/api.ts']],
	format: [['esm']],
	outDir: ['build'],
	splitting: [false, true],
	treeshake: [false, true],
	sourcemap: [false, true],
	clean: [false, true],
	skipNodeModulesBundle: [false, true],
}).reduce(
	(cases, [key, values]) => cases.flatMap((base) => [base, ...values.map((value) => ({ ...base, [key]: value }))]),
	[{}],
)

test.for([
	[{}, browserTargets],
	[{ target: 'js' }, browserTargets],
	[{ target: 'browser' }, browserTargets],
	[{ target: 'node' }, ['node22']],
])('resolves independent overrides for %j', ([preset, target]) => {
	expect.assertions(2 ** 3 * 3 ** 5)
	for (const options of overrides) {
		// Keep caller-owned arrays separate from the expected values.
		const input = structuredClone({ ...preset, ...options })
		expect(createTsUpOptions(input), JSON.stringify(input)).toStrictEqual({ ...defaults, ...options, target })
	}
})

test('applies defaults to explicit undefined fields and forwards custom build options', () => {
	const options = createTsUpOptions({
		entry: undefined,
		format: undefined,
		outDir: undefined,
		target: undefined,
		name: 'cli',
		noExternal: [/^@tevm\//],
	})
	expect(options).toStrictEqual({ ...defaults, target: browserTargets, name: 'cli', noExternal: [/^@tevm\//] })
})

test('reads the package name on each call while named presets retain the import-time name', () => {
	// Isolate the consumer's working directory and module cache from the Vitest worker.
	const cwd = mkdtempSync(join(tmpdir(), 'tevm-tsup-'))
	try {
		const script = `
			import { writeFileSync } from 'node:fs'
			writeFileSync('package.json', JSON.stringify({ name: 'first' }))
			const { browser, createTsUpOptions, js, node } = await import(process.argv[1])
			const names = [createTsUpOptions().name]
			writeFileSync('package.json', JSON.stringify({ name: 'second' }))
			names.push(createTsUpOptions().name)
			process.chdir(process.argv[2])
			names.push(createTsUpOptions().name)
			process.stdout.write(JSON.stringify({ names, presets: [js.name, browser.name, node.name] }))
		`
		const entry = new URL('../src/index.js', import.meta.url).href
		const args = ['--input-type=module', '-e', script, entry, process.cwd()]
		const result = execFileSync(process.execPath, args, { cwd, encoding: 'utf8' })
		expect(JSON.parse(result)).toStrictEqual({
			names: ['first', 'second', '@tevm/tsupconfig'],
			presets: ['first', 'first', 'first'],
		})
	} finally {
		rmSync(cwd, { recursive: true, force: true })
	}
})

test('declares the tsup peer imported by the published types', () => {
	const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
	expect(manifest.peerDependencies?.tsup).toEqual(expect.any(String))
})
