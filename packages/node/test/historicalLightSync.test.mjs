import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({
	resolve(specifier, context, next) {
		if (specifier === '@evmts/zevm/browser')
			return { url: new URL('./lightFactoryBoundary.mjs', import.meta.url).href, shortCircuit: true }
		return next(specifier, context)
	},
})
const { createLightClientBackend } = await import('../src/createLightClientBackend.js')
const key = Symbol.for('tevm.history.lightFactory')

test('light backend: first-sync failure identity survives every cleanup outcome, including thrown non-Errors', async () => {
	const failures = [
		new Error('initial sync failed'),
		{ code: -32042, data: ['Ω', null] },
		null,
		undefined,
		false,
		0,
		'',
		1n,
		Symbol('failure'),
	]
	for (const failure of failures)
		for (const cleanup of ['resolve', 'throw', 'reject']) {
			const events = []
			globalThis[key] = async () => ({
				sync: async () => {
					events.push('sync')
					throw failure
				},
				close: () => {
					events.push('close')
					if (cleanup === 'throw') throw new Error('cleanup exception')
					if (cleanup === 'reject') return Promise.reject(new Error('cleanup rejection'))
				},
			})
			let rejected = false
			try {
				await createLightClientBackend({ network: 'sepolia' })
			} catch (actual) {
				rejected = true
				assert.equal(actual, failure)
			}
			assert.equal(rejected, true)
			assert.deepEqual(events, ['sync', 'close'])
		}
	delete globalThis[key]
})

test('light backend: sync barrier prevents premature exposure, strips autoSync and delegates live operations', async () => {
	const calls = []
	let release
	const barrier = new Promise((resolve) => {
		release = resolve
	})
	const status = { ready: true, finalizedSlot: '0x0' }
	globalThis[key] = async (options) => {
		calls.push(['create', options])
		return {
			sync: async () => {
				calls.push(['sync'])
				await barrier
				return status
			},
			status: () => status,
			rpc: (wire) => {
				calls.push(['rpc', wire])
				return '{"jsonrpc":"2.0","id":1,"result":null}'
			},
			close: () => {
				calls.push(['close'])
			},
		}
	}
	let exposed = false
	const options = { network: 'sepolia', checkpoint: '0x1234', autoSync: true }
	const pending = createLightClientBackend(options).then((backend) => {
		exposed = true
		return backend
	})
	await new Promise((resolve) => setImmediate(resolve))
	assert.equal(exposed, false)
	assert.deepEqual(calls, [['create', { network: 'sepolia', checkpoint: '0x1234' }], ['sync']])
	release()
	const backend = await pending
	assert.equal(backend.status(), status)
	assert.equal(await backend.sync(), status)
	const raw = '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber"}'
	assert.equal(await backend.rpc(raw), '{"jsonrpc":"2.0","id":1,"result":null}')
	assert.equal(JSON.parse(await backend.rpc(`${raw}\0`)).error.code, -32700)
	await backend.close()
	assert.deepEqual(calls.slice(2), [['sync'], ['rpc', raw], ['close']])
	assert.deepEqual(options, { network: 'sepolia', checkpoint: '0x1234', autoSync: true })
	delete globalThis[key]
})

test('light backend: explicit no-sync and invalid options never initiate first sync', async () => {
	let creations = 0
	let syncs = 0
	globalThis[key] = async () => {
		creations++
		return {
			sync: () => {
				syncs++
			},
			rpc: () => null,
			close: () => {},
		}
	}
	const backend = await createLightClientBackend({ autoSync: false })
	assert.equal(creations, 1)
	assert.equal(syncs, 0)
	for (const options of [undefined, null, [], 0, false, { autoSync: 'true' }, { autoSync: 0 }, { autoSync: null }]) {
		await assert.rejects(createLightClientBackend(options), TypeError)
	}
	assert.equal(creations, 1)
	await backend.close()
	delete globalThis[key]
})
