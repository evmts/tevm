import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, matchesGlob } from 'node:path'
import { test } from 'node:test'
import { checkDeclarations, extractBaseline } from './api-compat.mjs'
import { checkFacade } from './facade-candidate.mjs'

const root = join(import.meta.dirname, '..')
const read = (file) => readFileSync(join(root, file), 'utf8')
const targets = read('PACKAGE.ts')
const manifest = JSON.parse(read('package.json'))
const declaration = (source, name) => {
	const prefix = `const ${name} = `
	const start = source.indexOf(prefix)
	assert.notEqual(start, -1, name)
	return source.slice(start, source.indexOf('\nconst ', start + prefix.length))
}

test('the Compose dev stage can install from its declared context and must produce real outputs', () => {
	const dockerfile = read('Dockerfile')
	assert.match(read('docker-compose.yml'), /context: \.\s+dockerfile: Dockerfile\s+target: dev/)
	assert.ok(dockerfile.includes(`FROM node:${read('.nvmrc').trim()}-`))
	assert.match(dockerfile, /mise install/)
	assert.match(dockerfile, /factory\/policy.json/)
	const commands = [
		'COPY . .',
		'checkout-native.mjs --build-only',
		'pnpm install --frozen-lockfile',
		'pnpm run build:dist',
		'pnpm run build:types',
	]
	let previous = -1
	for (const command of commands) {
		const index = dockerfile.indexOf(command)
		assert.ok(index > previous, command)
		previous = index
	}
	assert.doesNotMatch(dockerfile, /\|\| true|--ignore-scripts/)
	assert.match(dockerfile, /test -s \.\.\/zevm\/npm\/zevm\/native\/zevm.node/)
	assert.match(dockerfile, /test -s packages\/node\/dist\/index.js/)
	assert.match(dockerfile, /test -s packages\/node\/dist\/index.d.ts/)
	assert.doesNotMatch(read('docker-compose.yml'), /:\/app\/packages/)
})

test('both release gates check every package with a published declaration baseline', () => {
	const gate = declaration(targets, 'allApiCompat')
	assert.match(gate, /S\.Shell\.Test\(/)
	assert.ok(gate.includes("'factory/api-compat.mjs'"))
	assert.match(gate, /data: .*allTypes/)
	assert.match(gate, /network: true/)
	const packages = [...targets.matchAll(/import \{ Package as (\w+) \} from '\.\/(.+)\/PACKAGE.js'/g)]
	const expected = []
	for (const [, , path] of packages) {
		const source = read(`${path}/PACKAGE.ts`)
		if (!source.includes('const apiCompat = S.Api.Compat(')) continue
		assert.match(source, /baseline: S\.Npm\.Published/)
		expected.push(path)
	}
	assert.equal(expected.length, 14)
	const args = gate.split('args: [')[1].split(']')[0]
	const paths = [...args.matchAll(/'([^']+)'/g)].map((match) => match[1]).slice(1)
	assert.deepEqual(paths.sort(), expected.sort())
	for (const name of ['publish', 'prerelease']) {
		assert.match(declaration(targets, name), /gates: \[ci, allApiCompat\]/)
		assert.match(declaration(targets, name), /approval: 'required'/)
	}
})

test('declaration changes in ignored builds and facade subpaths require a version change', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-compat-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	writeFileSync(join(dir, '.gitignore'), 'dist/\ntypes/\n')
	for (const [name, entries] of [
		['@tevm/actions', ['dist/index.d.ts', 'dist/index.d.cts', 'types/action.d.ts']],
		['tevm', ['index.d.ts', 'index.d.cts', 'actions/index.d.ts', 'actions/index.d.cts']],
	]) {
		const candidate = join(dir, name, 'candidate')
		const published = join(dir, name, 'published')
		const writeManifest = (cwd, version, subpaths = {}) => {
			const pkg = {
				name,
				version,
				types: entries[0],
				files: name === 'tevm' ? ['index*', 'actions'] : ['dist', 'types', 'src'],
				exports: { '.': { import: { types: `./${entries[0]}` }, require: { types: `./${entries[1]}` } }, ...subpaths },
			}
			writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg))
		}
		for (const cwd of [candidate, published]) {
			for (const file of entries) {
				mkdirSync(dirname(join(cwd, file)), { recursive: true })
				writeFileSync(join(cwd, file), 'export type Value = string')
			}
			writeManifest(cwd, '2.0.0')
		}
		const check = () => checkDeclarations(candidate, published)
		check()
		// The declaration file stays on disk, but its public entry point is gone.
		const subpath = { './extra': { types: `./${entries.at(-1)}` } }
		writeManifest(published, '2.0.0', subpath)
		assert.throws(check, /type exports changed without a version bump/)
		writeManifest(candidate, '2.0.0', subpath)
		check()
		writeManifest(candidate, '3.0.0')
		check()
		for (const cwd of [candidate, published]) writeManifest(cwd, '2.0.0')
		for (const file of entries) {
			writeFileSync(join(candidate, file), 'export type Value = number')
			assert.throws(check, (error) => error.message.includes(file) && /without a version bump/.test(error.message))
			writeManifest(candidate, '2.0.1-next.0')
			check()
			writeManifest(candidate, '2.0.0')
			writeFileSync(join(candidate, file), 'export type Value = string')
		}
		const removed = entries.at(-1)
		rmSync(join(candidate, removed))
		assert.throws(check, (error) => error.message.includes(removed) && /without a version bump/.test(error.message))
		writeFileSync(join(candidate, removed), 'export type Value = string')
		rmSync(join(candidate, entries[1]))
		writeManifest(candidate, '2.0.1')
		assert.throws(check, /index\.d\.cts/)
		for (const file of entries) rmSync(join(published, file))
		writeFileSync(join(candidate, entries[1]), 'export type Value = string')
		assert.throws(check, /declaration/i)
	}
})

test('a candidate is compared with its own published version before latest', () => {
	const specs = (failure) => {
		const seen = []
		const run = (_command, args) => {
			seen.push(args[3])
			if (seen.length === 1 && failure) throw Object.assign(new Error('Command failed'), { stderr: failure })
		}
		extractBaseline({ name: 'tevm', version: '2.0.0-next.4' }, '/unused', run)
		return seen
	}
	assert.deepEqual(specs(), ['tevm@2.0.0-next.4'])
	assert.deepEqual(specs('npm error code ETARGET'), ['tevm@2.0.0-next.4', 'tevm'])
	assert.throws(() => specs('getaddrinfo ENOTFOUND registry.npmjs.org'), /Command failed/)
})

test('stable and prerelease publication stop at a failed compatibility check and preserve the hold', (t) => {
	const cwd = mkdtempSync(join(tmpdir(), 'tevm-gates-'))
	t.after(() => rmSync(cwd, { recursive: true, force: true }))
	mkdirSync(join(cwd, '.changeset'))
	mkdirSync(join(cwd, 'scripts'))
	writeFileSync(join(cwd, 'scripts/publish-changesets.sh'), 'echo reached-publisher\n')
	writeFileSync(join(cwd, 'pnpm'), '#!/bin/sh\necho "$@"\nexit "$VERDICT"\n', { mode: 0o755 })
	const run = (verdict, env = {}) =>
		spawnSync('sh', ['-c', manifest.scripts['release:publish']], {
			cwd,
			encoding: 'utf8',
			env: { ...env, PATH: `${cwd}:/bin:/usr/bin`, VERDICT: String(verdict) },
		})
	for (const name of ['release', 'prerelease']) {
		assert.match(read(`.github/workflows/${name}.yml`), /publish: pnpm release:publish/)
		if (name === 'prerelease') writeFileSync(join(cwd, '.changeset/pre.json'), '{}')
		const blocked = run(17)
		assert.equal(blocked.status, 17)
		assert.equal(blocked.stdout.trim(), 'exec smthrs target //:allApiCompat --no-cache')
		assert.match(run(0).stdout, /reached-publisher/)
	}
	const offline = { NODE_ENV: 'test', TEVM_SKIP_REGISTRY_CHECK: '1' }
	assert.equal(run(17, { ...offline, GITHUB_ACTIONS: 'true' }).status, 17)
	assert.equal(run(17, { TEVM_SKIP_REGISTRY_CHECK: '1' }).status, 17)
	assert.equal(run(17, offline).stdout.trim(), 'reached-publisher')
	writeFileSync(join(cwd, '.changeset/.publish-hold'), 'paused')
	const held = run(0)
	assert.equal(held.status, 1)
	assert.equal(held.stdout, '')
	assert.match(held.stderr, /paused/)
})

test('the generated CI entry runs the renderer check with declarations and rendered files as inputs', () => {
	assert.match(read('.github/workflows/ci.yml'), /smthrs target \/\/:ci/)
	assert.match(declaration(targets, 'ci'), /githubCheck/)
	const check = declaration(targets, 'githubCheck')
	assert.match(check, /'scripts\/factory\/render-github.mjs', '--check'/)
	for (const input of ['WORKSPACE.ts', '.github/PACKAGE.ts', '.github/workflows/', '.github/actions/setup/']) {
		assert.ok(check.includes(input), input)
	}
})

test('rootRegression runs the facade metric regression against its declared source', () => {
	const regression = declaration(targets, 'rootRegression')
	assert.match(regression, /'factory\/facade-exports\.test\.mjs'/)
	assert.ok(regression.includes("S.file('//.agents/uphill/metrics/architecture.ts')"))
})

test('sync receives facade outputs, barrels, manifests and docs from a root filegroup', () => {
	const sync = read('workflows/sync-public-surface/PACKAGE.ts')
	assert.match(sync, /data: \[root\.publicSurface,/)
	assert.doesNotMatch(sync, /S\.glob\(/)
	const surface = declaration(targets, 'publicSurface')
	assert.match(surface, /S\.Filegroup\(/)
	assert.match(surface, /facadeEntries/)
	const inputs = surface + declaration(targets, 'facadeEntries')
	const patterns = [...inputs.matchAll(/'([^']+)'/g)].map((match) => match[1])
	for (const file of [
		'packages/actions/src/index.js',
		'extensions/viem/src/index.js',
		'cli/src/index.ts',
		'tevm/jsr.json',
		'tevm/package.json',
		'tevm/typedoc.json',
		'docs/node/src/content/docs/reference/json-rpc.mdx',
		'sites/core/pages/index.mdx',
		...['ts', 'js', 'js.map', 'cjs', 'cjs.map', 'd.ts', 'd.cts'].flatMap((ext) => [
			`tevm/index.${ext}`,
			`tevm/actions/index.${ext}`,
		]),
	]) {
		assert.ok(
			patterns.some((pattern) => matchesGlob(file, pattern)),
			file,
		)
	}
})

test('public workflows admit only facade entry artifacts and run candidate-safe gates', () => {
	for (const workflow of ['add-jsonrpc-method', 'sync-public-surface', 'repair-rpc-regression']) {
		const source = read(`workflows/${workflow}/PACKAGE.ts`)
		assert.doesNotMatch(source + read(`workflows/${workflow}/SKILL.md`), /docs\/node\/pages/)
		const changes = source.split('changes: [')[1].split('],')[0]
		const patterns = [...changes.matchAll(/'([^']+)'/g)].map((match) => match[1])
		const allowed = (file) => patterns.some((pattern) => matchesGlob(file, pattern))
		assert.ok(allowed('docs/node/src/content/docs/reference/json-rpc.mdx'))
		for (const suffix of ['ts', 'js', 'js.map', 'cjs', 'cjs.map', 'd.ts', 'd.cts']) {
			assert.ok(allowed(`tevm/actions/index.${suffix}`), `${workflow} ${suffix}`)
		}
		assert.equal(allowed('tevm/cli.js'), false)
		assert.equal(allowed('tevm/actions/other.js'), false)
		const imports = new Map(
			[...source.matchAll(/import \{ Package as (\w+) \} from '\.\.\/\.\.\/(.+)\.js'/g)].map(([, alias, path]) => [
				alias,
				`${path}.ts`,
			]),
		)
		const gates = source
			.split('gates: [')[1]
			.split(']')[0]
			.split(',')
			.map((item) => item.trim())
			.filter(Boolean)
		assert.ok(gates.includes('root.facadeCandidateCheck'), workflow)
		if (workflow === 'sync-public-surface') assert.equal(gates[0], 'root.facadeCandidateCheck')
		for (const gate of gates) {
			const [owner, name] = gate.split('.')
			const rule = declaration(read(imports.get(owner)), name)
			assert.match(rule, /^const \w+ = (?:S\.)?Shell\.(Test|Build)\(/, gate)
		}
	}
	assert.match(declaration(targets, 'facadeCandidateCheck'), /'factory\/facade-candidate\.mjs'/)
})

test('the candidate check rejects stale JS, maps and types without rewriting the submitted files', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-facade-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	mkdirSync(join(dir, 'actions'))
	for (const file of ['package.json', 'tsconfig.json', 'tsup.config.js', 'index.ts', 'actions/index.ts']) {
		writeFileSync(join(dir, file), file)
	}
	const outputs = ['js', 'js.map', 'cjs', 'cjs.map', 'd.ts', 'd.cts'].flatMap((ext) => [
		`index.${ext}`,
		`actions/index.${ext}`,
	])
	const emit = (cwd) => {
		assert.equal(readFileSync(join(cwd, 'actions/index.ts'), 'utf8'), 'actions/index.ts')
		for (const file of outputs) writeFileSync(join(cwd, file), file)
	}
	emit(dir)
	checkFacade(dir, emit)
	for (const file of outputs) {
		const output = join(dir, file)
		writeFileSync(output, 'stale')
		assert.throws(
			() => checkFacade(dir, emit),
			(error) => error.message.includes(file),
		)
		assert.equal(readFileSync(output, 'utf8'), 'stale')
		writeFileSync(output, file)
	}
	rmSync(join(dir, 'actions/index.js'))
	assert.throws(() => checkFacade(dir, emit), /actions\/index.js/)
})

test('conformance waits for the corpus and the Lean differentials never cache', () => {
	const conformance = read('test/PACKAGE.ts')
	assert.match(declaration(conformance, 'conformanceCorpus'), /S\.Shell\.Test\(/)
	assert.match(declaration(conformance, 'conformanceCorpus'), /network: true/)
	assert.match(declaration(conformance, 'nativeConformance'), /conformanceCorpus/)
	assert.match(declaration(conformance, 'parityFast'), /\bhive,/)
	for (const name of ['hiveSmokeRegression', 'hiveSmoke', 'hiveRpcCompat', 'parityFast', 'parityFull']) {
		assert.match(declaration(conformance, name), /\bnativeAddon,/, name)
	}
	const lean = read('specs/lean/PACKAGE.ts')
	for (const name of ['protocol', 'primitives']) assert.match(declaration(lean, name), /Shell\.Run\(/)
})

test('retained Hive reports are outside both ignored runtime and cleanup paths', () => {
	assert.ok(read('.gitignore').includes('/test/hive/artifacts/'))
	assert.ok(read('test/PACKAGE.ts').includes("'hive/artifacts'"))
	for (const ext of ['json', 'log'])
		assert.ok(statSync(join(root, `test/hive/examples/tevm-hive-smoke.${ext}`)).isFile())
})
