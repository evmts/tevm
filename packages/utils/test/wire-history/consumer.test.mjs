// 2c7ea212 and ca2e4c3a. Compile generated consumers with the real TypeScript
// checker so a test runner that merely erases types cannot report success.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = new URL('./', import.meta.url)
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
const preamble = `
interface Row<T> { readonly value: T; tag?: string }
interface Maybe<T> { readonly next?: T | null }
interface Service { quota: bigint; save(value: bigint): void }
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2)
  ? (<T>() => T extends B ? 1 : 2) extends (<T>() => T extends A ? 1 : 2) ? true : false
  : false
type Assert<T extends true> = T
`

function model() {
	const options = { encoding: 'utf8', timeout: 90000, cwd: new URL('../../../../specs/lean/engine/', root) }
	const pin = readFileSync(new URL('lean-toolchain', options.cwd), 'utf8').trim()
	const version = execFileSync('lean', ['--version'], options).match(/version ([^,]+)/)?.[1]
	assert.equal(`leanprover/lean4:v${version}`, pin)
	const file = fileURLToPath(new URL('Shapes.lean', root))
	const output = execFileSync('lean', ['-DwarningAsError=true', '--run', file], options)
	const lines = output.trim().split('\n')
	for (const name of ['shape_preserved', 'data_converted', 'service_preserved', 'quantities_converted']) {
		const line = lines.shift()
		assert.ok(line.startsWith(`'Shapes.${name}' `), line)
		if (!line.endsWith('does not depend on any axioms')) {
			const axioms = line.match(/depends on axioms: \[(.*)\]$/)?.[1].split(', ')
			assert.ok(
				axioms?.every((a) => ['propext', 'Quot.sound', 'Classical.choice'].includes(a)),
				line,
			)
		}
	}
	const rows = lines.map((line) => JSON.parse(line))
	assert.equal(rows.length, 484 + 128)
	assert.equal(new Set(rows.slice(0, 484).map(([input]) => input)).size, 484)
	return rows
}

function project(t) {
	// tsc resolves relative imports from the physical cwd, including when TMPDIR is a symlink.
	const dir = realpathSync(mkdtempSync(join(tmpdir(), 'wire-consumer-')))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const write = (name, text) => writeFileSync(join(dir, name), text)
	const source = (name) => {
		const path = relative(dir, fileURLToPath(new URL(`../../src/${name}.js`, root))).replaceAll('\\', '/')
		return JSON.stringify(path.startsWith('../') ? path : `./${path}`)
	}
	write('package.json', '{"type":"module"}')
	write('abitype.ts', `export type { Hex } from ${source('abitype')}`)
	write(
		'tsconfig.json',
		JSON.stringify({
			compilerOptions: {
				target: 'ES2022',
				module: 'NodeNext',
				moduleResolution: 'NodeNext',
				strict: true,
				exactOptionalPropertyTypes: true,
				types: [],
				noEmit: true,
				skipLibCheck: true,
			},
			files: ['consumer.mts'],
		}),
	)
	const compile = (text) => {
		write('consumer.mts', `import type { Hex } from './abitype.js'\n${preamble}\n${text}`)
		const args = [tsc, '-p', '.', '--pretty', 'false', '--extendedDiagnostics']
		const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 90000, cwd: dir })
		assert.ifError(result.error)
		assert.equal(result.signal, null)
		assert.equal(result.stderr, '')
		return result
	}
	return { write, source, compile }
}

test('484 exhaustive and 128 seeded Lean wire shapes agree with the production type in a strict NodeNext consumer', (t) => {
	const { compile, source } = project(t)
	const imports = `import type { SerializeToJson } from ${source('SerializeToJson')}`
	const checks = model().map(
		([raw, wire], index) => `type Case${index} = Assert<Equal<SerializeToJson<${raw}>, ${wire}>>`,
	)
	const result = compile([imports, ...checks].join('\n'))
	assert.equal(result.status, 0, result.stdout)
	const count = Number(result.stdout.match(/^Instantiations:\s+(\d+)/m)?.[1])
	assert.ok(count > checks.length)
	t.diagnostic(`${checks.length} comparisons, ${count} total TypeScript instantiations`)
})

test('historical snapshots isolate the set conversion and nested interface regressions', (t) => {
	const { write, source, compile } = project(t)
	const blobs = [
		'4b546e4dccb7bd060c481696cd5bf8bba2232314',
		'7edfa25dd51e997d8dc2c977ac5af358478cab14',
		'0c3903abda83a7f643cbec19f652f3d970fa417e',
	]
	const lines = []
	for (const [i, blob] of blobs.entries()) {
		const bytes = readFileSync(new URL(`snapshots/${blob}.ts.txt`, root))
		assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), blob)
		write(`stage${i}.ts`, bytes)
		lines.push(`import type { SerializeToJson as Stage${i} } from './stage${i}.js'`)
	}
	lines.push(`import type { SerializeToJson as Stage3 } from ${source('SerializeToJson')}`)
	for (let i = 0; i <= 3; i++) {
		if (i === 0) lines.push('// @ts-expect-error bigint elements survived set conversion before ca2e4c3a')
		lines.push(`type Set${i} = Assert<Equal<Stage${i}<Set<bigint>>, ReadonlyArray<Hex>>>`)
		if (i < 2) lines.push('// @ts-expect-error arrays of interfaces escaped mapping before 2c7ea212')
		lines.push(`type Rows${i} = Assert<Equal<Stage${i}<Row<bigint>[]>, Row<Hex>[]>>`)
		lines.push(`type Control${i} = Assert<Equal<Stage${i}<bigint>, Hex>>`)
	}
	const result = compile(lines.join('\n'))
	assert.equal(result.status, 0, result.stdout)
	const control = compile(lines.filter((line) => !line.startsWith('//')).join('\n'))
	assert.notEqual(control.status, 0)
	const failures = control.stdout.split('\n').filter((line) => line.includes('error TS'))
	assert.equal(failures.length, 3, control.stdout)
	for (const diagnostic of failures) assert.match(diagnostic, /^consumer.mts\(\d+,\d+\): error TS2344:/)
})
