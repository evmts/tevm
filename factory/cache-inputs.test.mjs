import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import { test } from 'node:test'

const root = join(import.meta.dirname, '..')
const read = (file) => readFileSync(join(root, file), 'utf8')
const nx = JSON.parse(read('nx.json'))

test('both test schedulers include the rebuilt addon before looking up verdicts', (t) => {
	const source = read('PACKAGE.ts')
	assert.match(source, /const nativeTestData = \[\.\.\.aggregateData, S.file\('\/\/factory\/native-addon.sha256'\)\]/)
	for (const target of ['allHermeticTests', 'allCoverage', 'allFixtures', 'mechanicalPrePush']) {
		const block = source.split(`const ${target} = `)[1].split('\n})')[0]
		assert.match(block, /data: .*nativeTestData/, target)
	}
	for (const name of ['test:run', 'test:coverage']) assert.ok(nx.targetDefaults[name].inputs.includes('testFiles'))
	const runtime = nx.namedInputs.testFiles.find((input) => input.runtime)?.runtime
	assert.equal(runtime, 'node scripts/factory/native-addon-stamp.mjs')
	// Run the actual Nx input against a tiny, isolated sibling checkout.
	const dir = mkdtempSync(join(tmpdir(), 'tevm-cache-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const cwd = join(dir, 'tevm')
	const sibling = join(dir, 'zevm/npm/zevm/native')
	for (const path of [join(cwd, 'scripts/factory'), join(cwd, 'factory'), sibling]) mkdirSync(path, { recursive: true })
	for (const file of ['scripts/factory/native-addon-stamp.mjs', 'scripts/factory/lib.mjs']) {
		copyFileSync(join(root, file), join(cwd, file))
	}
	const digest = (bytes) => {
		writeFileSync(join(sibling, 'zevm.node'), bytes)
		const key = execFileSync(process.execPath, [runtime.split(' ')[1]], { cwd, encoding: 'utf8' })
		assert.equal(key, readFileSync(join(cwd, 'factory/native-addon.sha256'), 'utf8'))
		return key
	}
	const first = digest('original')
	assert.equal(digest('original'), first)
	assert.notEqual(digest('rebuilt'), first)
})

const project = async (name) => {
	const plugin = nx.plugins.find((path) => path === './factory/nx-builds.cjs')
	const [pattern, createNodes] = createRequire(import.meta.url)(join(root, plugin)).createNodesV2
	const file = `${name}/package.json`
	assert.ok(matchesGlob(file, pattern))
	const [[, result]] = await createNodes([file], {}, { workspaceRoot: root })
	return result.projects[name]
}

test('facade inputs omit generated siblings and outputs restore all conditional entry points', async () => {
	const { targets } = await project('tevm')
	const dist = targets['build:dist']
	const types = targets['build:types']
	const matches = (patterns, file) => patterns.some((pattern) => matchesGlob(file, pattern.replace('{projectRoot}', 'tevm')))
	const entries = JSON.parse(read('tevm/package.json')).exports
	for (const [path, branches] of Object.entries(entries)) {
		if (path === './package.json') continue
		const base = `tevm/${path === '.' ? '' : path.slice(2) + '/'}index`
		for (const target of [dist, types]) {
			assert.ok(matches(target.inputs, base + '.ts'), base)
			assert.ok(!matches(target.inputs, base + '.js'))
			assert.ok(!matches(target.inputs, base + '.d.ts'))
		}
		for (const branch of Object.values(branches)) {
			const output = 'tevm/' + branch.default.slice(2)
			assert.ok(matches(dist.outputs, output), output)
			assert.ok(matches(dist.outputs, output + '.map'))
			assert.ok(matches(types.outputs, 'tevm/' + branch.types.slice(2)))
		}
	}
	assert.ok(!matches(dist.outputs, 'tevm/cli.js'))
})

test('the contributor application caches the whole Vite output and builds once', async () => {
	const { targets } = await project('sites/contributor')
	const dist = targets['build:dist']
	assert.deepEqual(dist.outputs, ['{projectRoot}/dist'])
	for (const file of ['{projectRoot}/index.html', '{projectRoot}/public/**/*', '{projectRoot}/src/generated/factory-data.json', '{workspaceRoot}/docs/node/public/tevm-logo-dark.png']) {
		assert.ok(dist.inputs.includes(file), file)
	}
	assert.match(read('.nxignore'), /!sites\/contributor\/src\/generated\/factory-data.json/)
	assert.deepEqual(targets['build:app'].dependsOn, ['build:dist'])
	assert.equal(targets['build:app'].executor, 'nx:noop')
	const { scripts } = JSON.parse(read('package.json'))
	for (const name of ['all', 'build']) {
		const [libraries, apps] = scripts[name].split(' && ')
		assert.match(libraries, /build:dist/)
		assert.doesNotMatch(libraries, /build:app/)
		assert.match(apps, /--target=build:app --exclude=@tevm\/contributor/)
	}
})

test('the root has the tsconfig Nx requires before it loads a local plugin', () => {
	const local = nx.plugins.map((plugin) => plugin.plugin ?? plugin).filter((plugin) => plugin.startsWith('.'))
	assert.ok(local.length > 0)
	for (const plugin of local) assert.ok(existsSync(join(root, plugin)), plugin)
	assert.ok(['tsconfig.base.json', 'tsconfig.json'].some((file) => existsSync(join(root, file))))
})
