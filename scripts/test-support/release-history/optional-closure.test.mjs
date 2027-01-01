import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyOptionalClosure } from '../../verify-published-zevm.mjs'

const registry = 'https://registry.fixture.invalid'
function metadata(name, optionalDependencies = {}) {
	return {
		name,
		version: '0.1.0',
		optionalDependencies,
		dist: { tarball: `${registry}/archives/${encodeURIComponent(name)}.tgz`, integrity: 'sha512-fixture' },
	}
}
function lookupFor(data, calls = []) {
	return async (url, options) => {
		calls.push([url, options?.method ?? 'GET'])
		if (options?.method === 'HEAD') return { ok: true }
		const name = decodeURIComponent(new URL(url).pathname.split('/')[1])
		return data[name] ? { ok: true, json: async () => data[name] } : { ok: false, status: 404 }
	}
}
test('5db0cf7528d31c421b0ba99d4da9e500c303aee8: optional platform closure traverses shared dependencies and cycles once', async () => {
	const graph = {
			root: metadata('root', { linux: '0.1.0', darwin: '0.1.0' }),
			linux: metadata('linux', { shared: '0.1.0' }),
			darwin: metadata('darwin', { shared: '0.1.0' }),
			shared: metadata('shared', { root: '0.1.0' }),
		},
		calls = []
	assert.deepEqual(
		await verifyOptionalClosure('root', '0.1.0', { registryUrl: `${registry}///`, fetchImpl: lookupFor(graph, calls) }),
		['root@0.1.0', 'linux@0.1.0', 'darwin@0.1.0', 'shared@0.1.0'],
	)
	assert.equal(calls.filter((c) => c[1] === 'GET').length, 4)
	assert.equal(calls.filter((c) => c[1] === 'HEAD').length, 4)
})
test('closure rejects missing non-host platforms and aggregates pin, metadata, URL and integrity errors', async () => {
	const graph = {
		root: metadata('root', { linux: '0.1.0', darwin: '0.1.0', bad: '^0.1.0' }),
		linux: { ...metadata('linux'), name: 'impostor' },
	}
	await assert.rejects(
		verifyOptionalClosure('root', '0.1.0', { registryUrl: registry, fetchImpl: lookupFor(graph) }),
		(e) => {
			assert.match(e.message, /linux@0.1.0: registry metadata describes impostor/)
			assert.match(e.message, /darwin.*HTTP 404/)
			assert.match(e.message, /bad must pin one exact version/)
			return true
		},
	)
	for (const mutation of [
		{ dist: { tarball: 'https://other.invalid/x', integrity: 'sha512-good' } },
		{ dist: { tarball: 'not a URL', integrity: 'sha512-good' } },
		{ dist: { tarball: `${registry}/root.tgz`, integrity: 'sha256-wrong' } },
		{ version: '0.2.0' },
	]) {
		await assert.rejects(
			verifyOptionalClosure('root', '0.1.0', {
				registryUrl: registry,
				fetchImpl: lookupFor({ root: { ...metadata('root'), ...mutation } }),
			}),
			/incomplete/,
		)
	}
})
test('closure never requests metadata for non-exact versions; HTTP HEAD and transport failures reject', async () => {
	for (const version of ['*', 'latest', 'workspace:*', '^0.1.0', '0.1', 'file:foo']) {
		await assert.rejects(
			verifyOptionalClosure('root', version, {
				registryUrl: registry,
				fetchImpl: () => assert.fail('invalid version reached network'),
			}),
			/must pin one exact version/,
		)
	}
	await assert.rejects(
		verifyOptionalClosure('root', '0.1.0', {
			registryUrl: registry,
			fetchImpl: async (_, o) =>
				o?.method === 'HEAD' ? { ok: false, status: 403 } : { ok: true, json: async () => metadata('root') },
		}),
		/archive .*HTTP 403/,
	)
	await assert.rejects(
		verifyOptionalClosure('root', '0.1.0', {
			registryUrl: registry,
			fetchImpl: async () => {
				throw new Error('fixture unavailable')
			},
		}),
		/fixture unavailable/,
	)
})
test('deterministic optional-closure graph fuzz and 256-package bounded traversal', async () => {
	for (let seed = 0; seed < 64; seed++) {
		const graph = {},
			size = 2 + (seed % 15)
		for (let i = 0; i < size; i++) {
			const deps = {}
			if (i + 1 < size) deps[`p${i + 1}`] = '0.1.0'
			deps[`p${(i * 17 + seed) % size}`] = '0.1.0'
			graph[`p${i}`] = metadata(`p${i}`, deps)
		}
		const calls = [],
			result = await verifyOptionalClosure('p0', '0.1.0', { registryUrl: registry, fetchImpl: lookupFor(graph, calls) })
		assert.equal(result.length, size)
		assert.equal(new Set(result).size, size)
		assert.equal(calls.length, 2 * size)
	}
	const graph = {}
	for (let i = 0; i < 257; i++) graph[`p${i}`] = metadata(`p${i}`, i < 256 ? { [`p${i + 1}`]: '0.1.0' } : {})
	const calls = []
	await assert.rejects(
		verifyOptionalClosure('p0', '0.1.0', { registryUrl: registry, fetchImpl: lookupFor(graph, calls) }),
		/exceeds 256 packages/,
	)
	assert.equal(calls.length, 512)
	delete graph.p255.optionalDependencies.p256
	assert.equal(
		(await verifyOptionalClosure('p0', '0.1.0', { registryUrl: registry, fetchImpl: lookupFor(graph) })).length,
		256,
	)
})
