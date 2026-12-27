import './no-typescript.mjs'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const {
	planPublishLayers,
	applyPublishPrep,
	restorePublishPrep,
	planZevmPublishResolution,
	validateChangesetLockstep,
	verifyExternalRegistryAvailability,
} = await import('../../prepare-changeset-publish.mjs')
const fields = ['dependencies', 'peerDependencies', 'optionalDependencies']
const entry = (name, extra = {}) => ({
	pkg: { name, version: '1.2.3', ...extra },
	relDir: `packages/${name}`,
	manifestPath: `/fixture/${name}/package.json`,
})
const sandbox = (fn) => {
	const dir = mkdtempSync(join(tmpdir(), 'release-history-'))
	const checkout = join(dir, 'checkout')
	mkdirSync(checkout)
	try {
		return fn(checkout)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

test('all runtime edge kinds order before dependents; development edges do not block', () => {
	for (const field of fields) {
		const a = entry('a', { [field]: { b: 'workspace:*' }, devDependencies: { c: 'workspace:*' } }),
			b = entry('b'),
			c = entry('c', { dependencies: { a: 'workspace:*' } })
		assert.deepEqual(
			planPublishLayers([c, a, b]).map((l) => l.map((e) => e.pkg.name)),
			[['b'], ['a'], ['c']],
		)
		assert.throws(() => planPublishLayers([entry('a', { [field]: { a: '*' } })]), /cycle/)
		assert.throws(
			() => planPublishLayers([entry('a', { [field]: { b: '*' } }), entry('b', { dependencies: { a: '*' } })]),
			/cycle/,
		)
	}
})

test('exhaustive 4-node directed graphs: independent reachability oracle detects every cycle and layer edge', () => {
	// 12 possible non-self edges: 4096 graphs, including disconnected cycles.
	const pairs = []
	for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) pairs.push([i, j])
	for (let mask = 0; mask < 4096; mask++) {
		const graph = Array.from({ length: 4 }, (_, i) => entry(String(i))),
			reach = Array.from({ length: 4 }, () => Array(4).fill(false))
		pairs.forEach(([i, j], bit) => {
			if (mask & (1 << bit)) {
				;(graph[i].pkg[fields[bit % 3]] ??= {})[String(j)] = '*'
				reach[i][j] = true
			}
		})
		for (let k = 0; k < 4; k++)
			for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) reach[i][j] ||= reach[i][k] && reach[k][j]
		if (reach.some((row, i) => row[i])) {
			assert.throws(() => planPublishLayers(graph), /cycle/)
			continue
		}
		const layers = planPublishLayers(graph),
			positions = new Map(layers.flatMap((l, k) => l.map((e) => [e.pkg.name, k])))
		assert.equal(positions.size, 4)
		assert.equal(layers.flat().length, 4)
		// Maximal parallelism requires the earliest legal layer for every package.
		const depth = (node) =>
			Math.max(0, ...pairs.map(([i, j], bit) => (i === node && mask & (1 << bit) ? 1 + depth(j) : 0)))
		for (let i = 0; i < 4; i++) assert.equal(positions.get(String(i)), depth(i), `mask ${mask} node ${i}`)
		pairs.forEach(([i, j], bit) => {
			if (mask & (1 << bit))
				assert.ok(positions.get(String(j)) < positions.get(String(i)), `mask ${mask} edge ${i}->${j}`)
		})
		assert.deepEqual(
			planPublishLayers([...graph].reverse()).map((l) => l.map((e) => e.pkg.name).sort()),
			layers.map((l) => l.map((e) => e.pkg.name).sort()),
		)
	}
})

test('preparation backs up exact bytes, refuses overwrite, restores idempotently and validates before mutation', () =>
	sandbox((root) => {
		const file = join(root, 'package.json'),
			backup = join(root, '.changeset/backup.json'),
			original = ' {"name":"fixture"}\r\n'
		writeFileSync(file, original)
		const edits = [{ path: file, nextContent: '{"private":true}\n' }]
		assert.throws(() => applyPublishPrep([...edits, { path: join(root, 'absent'), nextContent: '' }], backup), /ENOENT/)
		assert.equal(readFileSync(file, 'utf8'), original)
		assert.equal(existsSync(backup), false)
		applyPublishPrep(edits, backup)
		assert.equal(readFileSync(file, 'utf8'), edits[0].nextContent)
		assert.equal(JSON.parse(readFileSync(backup)).files[file], original)
		assert.throws(() => applyPublishPrep([{ path: file, nextContent: 'corruption' }], backup), /already exists/)
		assert.equal(restorePublishPrep(backup), 1)
		assert.equal(readFileSync(file, 'utf8'), original)
		assert.equal(restorePublishPrep(backup), 0)
	}))

test('ordered preparation resolves runtime and development shorthand preserving dependency order', () =>
	sandbox((root) => {
		const a = entry('@tevm/a'),
			b = entry('@tevm/b')
		for (const field of [...fields, 'devDependencies']) a.pkg[field] = { external: '^9.0.0', '@tevm/b': 'workspace:^' }
		const before = JSON.stringify(a)
		const plan = planZevmPublishResolution([a, b], root, true)
		assert.deepEqual(plan.errors, [])
		assert.equal(plan.edits.length, 1)
		const changed = JSON.parse(plan.edits[0].nextContent)
		for (const field of [...fields, 'devDependencies']) {
			assert.equal(changed[field]['@tevm/b'], '^1.2.3')
			assert.deepEqual(Object.keys(changed[field]), ['external', '@tevm/b'])
		}
		assert.equal(JSON.stringify(a), before)
		assert.equal(planZevmPublishResolution([a, b], root, false).edits.length, 0)
	}))

test('fixed changeset groups reject linked partial releases and skew but exclude private and sibling packages', () =>
	sandbox((root) => {
		mkdirSync(join(root, '.changeset'))
		const config = { fixed: [['@tevm/*', 'tevm']], linked: [] }
		const save = () => writeFileSync(join(root, '.changeset/config.json'), JSON.stringify(config))
		save()
		const pkgs = [
			entry('@tevm/a'),
			entry('tevm'),
			entry('@tevm/private', { private: true, version: '9.0.0' }),
			{ ...entry('@evmts/zevm', { version: '9.0.0' }), relDir: '../zevm/npm' },
		]
		assert.deepEqual(validateChangesetLockstep(root, pkgs), [])
		pkgs[0].pkg.version = '1.2.4'
		assert.match(validateChangesetLockstep(root, pkgs).join('\n'), /version skew/)
		config.linked = [['tevm']]
		save()
		assert.match(validateChangesetLockstep(root, pkgs).join('\n'), /partial releases/)
	}))

test('external registry lookup deduplicates per dependency and checks each requested range', async () => {
	let calls = 0
	const rewrites = [
		{ pkgName: 'a', depName: '@evmts/zevm', to: '^1.2.0' },
		{ pkgName: 'b', depName: '@evmts/zevm', to: '^2.0.0' },
	]
	const errors = await verifyExternalRegistryAvailability(rewrites, {
		registryUrl: 'https://fixture.invalid/',
		fetchImpl: async (url) => {
			calls++
			assert.equal(url, 'https://fixture.invalid/@evmts%2Fzevm')
			return { ok: true, json: async () => ({ versions: { '1.2.3': {} } }) }
		},
	})
	assert.equal(calls, 1)
	assert.equal(errors.length, 1)
	assert.match(errors[0], /b:.*not published/)
})

test('9bcbf8fcbc05d1777d541941ec579502634f5d97: cached lookup failure preserves diagnostics for every dependent', async () => {
	const rewrites = Array.from({ length: 40 }, (_, i) => ({
		pkgName: `consumer-${i}`,
		depName: '@evmts/zevm',
		to: '^1.0.0',
	}))
	for (const failure of ['http', 'throw', 'non-error', 'json']) {
		let calls = 0
		const errors = await verifyExternalRegistryAvailability(rewrites, {
			fetchImpl: async () => {
				calls++
				if (failure === 'throw') throw new Error('fixture outage')
				if (failure === 'non-error') throw 'fixture rejected'
				if (failure === 'json')
					return {
						ok: true,
						json: async () => {
							throw new Error('fixture malformed JSON')
						},
					}
				return { ok: false, status: 503 }
			},
		})
		assert.equal(calls, 1)
		assert.equal(errors.length, rewrites.length)
		const detail = {
			http: 'failed with HTTP 503',
			throw: 'errored (fixture outage)',
			'non-error': 'errored (fixture rejected)',
			json: 'errored (fixture malformed JSON)',
		}[failure]
		assert.deepEqual(
			errors,
			rewrites.map((r) => `${r.pkgName}: registry lookup for ${r.depName} ${detail}`),
		)
		assert.ok(errors.every((e) => !e.includes('not published')))
	}
})

test('e3f1198f7d99890d3f23d52265b420986fa63e2b: sibling resolution plans runtime shorthand and private edits without writing', () =>
	sandbox((root) => {
		const siblingDir = join(root, '../zevm/npm/zevm')
		mkdirSync(siblingDir, { recursive: true })
		const siblingPath = join(siblingDir, 'package.json')
		writeFileSync(siblingPath, JSON.stringify({ name: '@evmts/zevm', version: '0.2.0' }))
		const sibling = {
			dir: siblingDir,
			relDir: '../zevm/npm/zevm',
			manifestPath: siblingPath,
			pkg: { name: '@evmts/zevm', version: '0.2.0' },
		}
		const a = entry('tevm', {
			dependencies: { '@evmts/zevm': 'workspace:*' },
			peerDependencies: { '@evmts/zevm': 'workspace:^' },
			optionalDependencies: { '@evmts/zevm': 'workspace:~' },
			devDependencies: { '@evmts/zevm': 'workspace:*' },
		})
		const plan = planZevmPublishResolution([a, sibling], root)
		assert.deepEqual(plan.errors, [])
		assert.deepEqual(
			plan.rewrites.map((r) => r.to),
			['0.2.0', '^0.2.0', '~0.2.0'],
		)
		const prepared = JSON.parse(plan.edits.find((e) => e.path === a.manifestPath).nextContent)
		assert.equal(prepared.devDependencies['@evmts/zevm'], 'workspace:*')
		assert.equal(JSON.parse(plan.edits.find((e) => e.path === siblingPath).nextContent).private, true)
		assert.equal(JSON.parse(readFileSync(siblingPath)).private, undefined)
		assert.match(planZevmPublishResolution([a], root).errors.join('\n'), /sibling .* missing/)
		sibling.pkg.version = '00.2.0'
		assert.match(planZevmPublishResolution([a, sibling], root).errors.join('\n'), /invalid sibling version/)
	}))
