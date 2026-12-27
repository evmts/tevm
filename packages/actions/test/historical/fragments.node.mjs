import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { bytesToHex, hexToBytes } = await import('viem')
const fragments = JSON.parse(readFileSync(new URL('./retired-fragments.json', import.meta.url), 'utf8'))
// These execute unchanged complete expressions/branches from actual old/new diff hunks.
// Their surrounding retired handlers and VM/receipt backends are unavailable. They are
// fragment-level differential regressions, explicitly not full-handler or EVM coverage.
const expression = (revision, version, names) => new Function(...names, `return (${fragments[revision][version]})`)
const storageBranch = (version) =>
	new Function(
		'vm',
		'params',
		'bytesToHex',
		'hexToBytes',
		'createAddress',
		`return (async () => { const tag = 'latest'; ${fragments['1e4aa9201f9c67e79997d1068b98c397d6dc8c89'][version]} })()`,
	)

test('retired diff fragments b57aea2b: null topic wildcard survives positional and OR-array conversion', () => {
	const names = ['params', 'isArray', 'hexToBytes']
	const before = expression('b57aea2bbb161eeb1f3f30851dec8058ac32cd98', 'before', names)
	const after = expression('b57aea2bbb161eeb1f3f30851dec8058ac32cd98', 'after', names)
	const choices = [null, '0x12', '0xabcd', ['0x12', '0xabcd'], []]
	let discriminating = 0
	for (let encoded = 0; encoded < 625; encoded++) {
		let n = encoded
		const topics = Array.from({ length: 4 }, () => {
			const choice = choices[n % 5]
			n = Math.floor(n / 5)
			return choice
		})
		const params = { filterParams: { topics } }
		const original = structuredClone(params)
		const expected = topics.map((topic) =>
			topic === null
				? null
				: Array.isArray(topic)
					? topic.map((hex) => Uint8Array.from(Buffer.from(hex.slice(2), 'hex')))
					: Uint8Array.from(Buffer.from(topic.slice(2), 'hex')),
		)
		assert.deepEqual(after(params, Array.isArray, hexToBytes), expected)
		assert.deepEqual(params, original)
		if (topics.includes(null)) {
			assert.throws(() => before(params, Array.isArray, hexToBytes))
			discriminating++
		} else assert.deepEqual(before(params, Array.isArray, hexToBytes), expected)
	}
	assert.equal(discriminating, 369)
	assert.equal(after({ filterParams: {} }, Array.isArray, hexToBytes), undefined)
})

test('retired diff fragments 1e4aa920: every storage byte width matches a numeric big-endian oracle', async () => {
	const before = storageBranch('before'),
		after = storageBranch('after')
	let discriminating = 0
	for (let length = 0; length <= 32; length++) {
		for (let trial = 0; trial < 16; trial++) {
			const raw = Uint8Array.from({ length }, (_, i) => ((i * 37 + trial * 19 + 1) % 255) + 1)
			const saved = raw.slice()
			const params = { address: `0x${'ab'.repeat(20)}`, position: '0x01' }
			const vm = {
				stateManager: {
					async getStorage(address, slot) {
						assert.equal(address, params.address)
						// Preserve the historical position conversion; this regression checks values.
						assert.deepEqual(slot, Uint8Array.from([1, ...Array(31).fill(0)]))
						return raw
					},
				},
			}
			// The address constructor is an explicit boundary adapter, not a historical dependency.
			const args = [vm, params, bytesToHex, hexToBytes, (address) => address]
			const hex = Buffer.from(raw).toString('hex')
			const expected = `0x${(hex ? BigInt(`0x${hex}`) : 0n).toString(16).padStart(64, '0')}`
			assert.equal(await after(...args), expected)
			assert.deepEqual(raw, saved)
			if (length > 0 && length < 32) {
				assert.notEqual(await before(...args), expected)
				discriminating++
			} else assert.equal(await before(...args), expected)
		}
	}
	assert.equal(discriminating, 496)
})

test('retired diff fragments 1883609d: exhaustive valid automine policies depend on explicit chain intent', () => {
	const names = ['client', 'params']
	const before = expression('1883609d1aed020129f5bec3880de6dbf4337d97', 'before', names)
	const after = expression('1883609d1aed020129f5bec3880de6dbf4337d97', 'after', names)
	const values = [undefined, false, 'never', true, 'always', 'on-success']
	let discriminating = 0
	for (const mode of ['auto', 'manual', 'interval']) {
		for (const chain of values)
			for (const pool of values)
				for (const deprecated of values) {
					const params = { addToBlockchain: chain, addToMempool: pool, createTransaction: deprecated }
					const client = { miningConfig: { type: mode } }
					const expected = mode === 'auto' && [true, 'always', 'on-success'].includes(chain)
					assert.equal(after(client, params), expected)
					if (before(client, params) !== expected) discriminating++
				}
	}
	assert.equal(discriminating, 76)
})

const asyncFragment = (revision, version, names) =>
	new Function(
		...names,
		`return (async () => { ${fragments[revision][version]}\n${revision.startsWith('ead0e332') ? 'return nonce' : ''} })()`,
	)
test('retired diff fragments ead0e332: gapped, stale and duplicate pending nonces never collide or precede account state', async () => {
	const names = ['vm', 'sender', 'txs']
	const before = asyncFragment('ead0e3329b42a3dad1f3bb3fefcd982feb3aeb40', 'before', names)
	const after = asyncFragment('ead0e3329b42a3dad1f3bb3fefcd982feb3aeb40', 'after', names)
	let state = 0x1636
	const random = () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0
		return state
	}
	let distinguishing = 0
	for (let i = 0; i < 1024; i++) {
		const account = (1n << BigInt(i % 200)) + BigInt(random() % 200)
		const nonces = Array.from({ length: i % 31 }, () => account + BigInt(random() % 101) - 50n).filter((n) => n >= 0n)
		const txs = nonces.map((nonce) => ({ tx: { nonce } }))
		const saved = structuredClone(txs)
		const vm = {
			stateManager: {
				getAccount: async (sender) => {
					assert.equal(sender, 'sender')
					return { nonce: account }
				},
			},
		}
		const sorted = [...nonces].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
		const last = sorted.at(-1)
		const expected = last !== undefined && last >= account ? last + 1n : account
		const actual = await after(vm, 'sender', txs)
		assert.equal(actual, expected)
		assert.ok(actual >= account)
		assert.ok(nonces.every((nonce) => nonce < actual))
		assert.deepEqual(txs, saved)
		if ((await before(vm, 'sender', txs)) !== actual) distinguishing++
	}
	assert.ok(distinguishing > 800)
	assert.equal(await after({ stateManager: { getAccount: async () => undefined } }, 'sender', []), 0n)
	// Count accesses instead of relying on machine-dependent timing: a long gapped pool
	// remains one linear pass rather than searching every missing nonce.
	let reads = 0
	const longPool = Array.from({ length: 20000 }, (_, i) => ({
		tx: {
			get nonce() {
				reads++
				return BigInt(i) * 1000000n
			},
		},
	}))
	assert.equal(
		await after({ stateManager: { getAccount: async () => ({ nonce: 0n }) } }, 'sender', longPool),
		19999000001n,
	)
	assert.equal(reads, 40000)
})

test('retired diff fragments bb26569b: async block formatter settles before JSON-RPC serialization and preserves rejection', async () => {
	const names = ['request', 'block', 'blockToJsonRpcBlock']
	const before = asyncFragment('bb26569b46c818ffc27ca1a3da7c1c86a3bd1596', 'before', names)
	const after = asyncFragment('bb26569b46c818ffc27ca1a3da7c1c86a3bd1596', 'after', names)
	for (const transactions of [undefined, false, true]) {
		const request = { id: 42, method: 'eth_getBlockByNumber', params: ['latest', transactions] }
		const block = { number: '0x10', transactions: ['0x1234'] }
		let release
		const deferred = new Promise((resolve) => {
			release = resolve
		})
		let finished = false
		const format = (received, include) => {
			assert.equal(received, block)
			assert.equal(include, transactions ?? false)
			return deferred
		}
		const oldResponse = await before(request, block, format)
		assert.equal(oldResponse.result, deferred)
		assert.deepEqual(JSON.parse(JSON.stringify(oldResponse)).result, {})
		const pending = after(request, block, format).then((value) => {
			finished = true
			return value
		})
		await Promise.resolve()
		assert.equal(finished, false)
		release(block)
		assert.deepEqual(JSON.parse(JSON.stringify(await pending)), {
			method: request.method,
			result: block,
			jsonrpc: '2.0',
			id: 42,
		})
	}
	const failure = new Error('formatter rejected')
	await assert.rejects(
		after({ params: [], method: 'eth_getBlockByNumber' }, {}, async () => {
			throw failure
		}),
		(error) => error === failure,
	)
})
