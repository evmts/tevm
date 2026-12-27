import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyRegistryIntegrity } from '../../publish-registry-integrity.mjs'

const artifact = (name = '@tevm/common') => ({
	name,
	version: '1.0.0-next.9',
	integrity: 'sha512-tested',
	registry: 'https://fixture.invalid///',
})
const response = (a, status = 200) => ({
	status,
	ok: status === 200,
	json: async () => ({ name: a.name, version: a.version, dist: { integrity: a.integrity } }),
})

test('registry identity: every field is immutable; missing versions are allowed only before publication', async () => {
	const a = artifact()
	for (const key of ['name', 'version', 'integrity']) {
		const wrong = { ...a, [key]: 'wrong' }
		await assert.rejects(
			verifyRegistryIntegrity([a], { lookup: async () => response(wrong) }),
			/differs from the archive/,
		)
	}
	await verifyRegistryIntegrity([a], { lookup: async () => response(a) })
	await verifyRegistryIntegrity([a], { lookup: async () => response(a, 404) })
	await assert.rejects(
		verifyRegistryIntegrity([a], { published: true, timeout: 0, lookup: async () => response(a, 404) }),
		/still missing/,
	)
	for (const status of [401, 403, 429, 500, 503])
		await assert.rejects(
			verifyRegistryIntegrity([a], { lookup: async () => response(a, status) }),
			new RegExp(`HTTP ${status}`),
		)
	await assert.rejects(
		verifyRegistryIntegrity([a], {
			lookup: async () => {
				throw new Error('offline fixture')
			},
		}),
		/offline fixture/,
	)
})

test('registry polling retries only missing versions and bypasses caches with encoded names', async () => {
	const a = artifact(),
		b = artifact('@tevm/memory-client'),
		calls = [],
		sleeps = []
	await verifyRegistryIntegrity([a, b], {
		published: true,
		timeout: 10000,
		lookup: async (url, options) => {
			assert.equal(options.cache, 'no-store')
			assert.ok(options.signal instanceof AbortSignal)
			calls.push(url)
			const value = url.includes('memory-client') ? b : a
			return response(value, value === b && calls.length === 2 ? 404 : 200)
		},
		sleep: async (ms) => {
			sleeps.push(ms)
		},
	})
	assert.deepEqual(
		calls,
		[a, b, b].map((x) => `https://fixture.invalid/${encodeURIComponent(x.name)}/${encodeURIComponent(x.version)}`),
	)
	assert.equal(sleeps.length, 1)
	assert.ok(sleeps[0] > 0 && sleeps[0] <= 10000)
})

test('deterministic fuzz: independently corrupted registry identities never pass (384 cases)', async () => {
	for (let i = 0; i < 384; i++) {
		const a = { ...artifact(`@tevm/fixture-${i}`), version: `1.0.${i}`, integrity: `sha512-${i}` }
		const key = ['name', 'version', 'integrity'][i % 3]
		const wrong = { ...a, [key]: `${a[key]}-corrupt` }
		await assert.rejects(verifyRegistryIntegrity([a], { lookup: async () => response(wrong) }), /differs/)
		await verifyRegistryIntegrity([a], { lookup: async () => response(a) })
	}
})

test('registry batch performance: 1000 artifacts require exactly 1000 lookups and no sleeps', async () => {
	const artifacts = Array.from({ length: 1000 }, (_, i) => artifact(`@tevm/p-${i}`)),
		byUrl = new Map(artifacts.map((a) => [`https://fixture.invalid/${encodeURIComponent(a.name)}/${a.version}`, a]))
	let calls = 0
	await verifyRegistryIntegrity(artifacts, {
		lookup: async (url) => {
			calls++
			return response(byUrl.get(url))
		},
		sleep: async () => assert.fail('unexpected retry'),
	})
	assert.equal(calls, 1000)
})

test('registry timeout uses bounded sleeps and reports only unresolved versions', async () => {
	const originalNow = Date.now,
		waits = [],
		calls = [],
		a = artifact('@tevm/ready'),
		b = artifact('@tevm/missing')
	let now = 100
	Date.now = () => now
	try {
		await assert.rejects(
			verifyRegistryIntegrity([a, b], {
				published: true,
				timeout: 25000,
				lookup: async (url) => {
					calls.push(url)
					return response(url.includes('ready') ? a : b, url.includes('ready') ? 200 : 404)
				},
				sleep: async (ms) => {
					waits.push(ms)
					now += ms
				},
			}),
			(error) => {
				assert.match(error.message, /@tevm\/missing@1.0.0-next.9/)
				assert.ok(!error.message.includes('@tevm/ready'))
				return true
			},
		)
		assert.deepEqual(waits, [10000, 10000, 5000])
		assert.equal(calls.filter((c) => c.includes('ready')).length, 1)
		assert.equal(calls.filter((c) => c.includes('missing')).length, 4)
	} finally {
		Date.now = originalNow
	}
})
