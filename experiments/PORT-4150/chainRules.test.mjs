// node --test experiments/PORT-4150/chainRules.test.mjs
import assert from 'node:assert/strict'
import { createPublicKey, verify } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { createZevmEngine } from '../../packages/node/src/index.js'
import {
	diffFingerprints,
	expectedFingerprint,
	forkChain,
	httpRequest,
	matchHardfork,
	readFingerprint,
} from './chainRules.mjs'
import { P256_VECTOR } from './p256Vector.mjs'
import { decodeFingerprint, FEATURES, PROBE } from './probe.mjs'
import { startUpstream } from './startUpstream.mjs'
import { CHAINS } from './upstream.mjs'
import { runWorkload, WORKLOAD } from './workload.mjs'

/** @type {Awaited<ReturnType<typeof startUpstream>>} */
let upstream
before(async () => {
	upstream = await startUpstream()
})
after(() => upstream?.stop())
const url = (/** @type {string} */ name) => `${upstream.url}/${name}`

describe('forkChain', () => {
	for (const [name, chain] of Object.entries(CHAINS)) {
		it(`discovers and reproduces ${name} from its URL alone`, async () => {
			const fork = await forkChain(createZevmEngine, { url: url(name), strict: true })
			try {
				assert.equal(fork.chainId, chain.chainId)
				assert.equal(fork.hardfork, 'next' in chain ? chain.next : 'active' in chain ? chain.active : chain.hardfork)
				assert.deepEqual(fork.divergent, [])
				// The receipt comes from an unforked twin; the fork itself must match it.
				assert.deepEqual(await readFingerprint(fork.engine.request), await readFingerprint(httpRequest(url(name))))
				assert.deepEqual(await runWorkload(fork.engine.request), await runWorkload(httpRequest(url(name))))
			} finally {
				await fork.engine.close()
			}
		})
	}

	it('uses the rules in force at a pinned historical block', async () => {
		for (const [blockNumber, hardfork] of /** @type {const} */ ([
			[4, 'cancun'],
			[5, 'osaka'],
		])) {
			const fork = await forkChain(createZevmEngine, { url: url('upgraded'), blockNumber, strict: true })
			assert.equal(fork.hardfork, hardfork)
			await fork.engine.close()
		}
	})

	it('reports a rule the engine cannot reproduce, and rejects it in strict mode', async () => {
		const fork = await forkChain(createZevmEngine, { url: url('rip7212') })
		assert.equal(fork.hardfork, 'cancun')
		assert.deepEqual(fork.divergent, ['p256verify'])
		await fork.engine.close()
		await assert.rejects(forkChain(createZevmEngine, { url: url('rip7212'), strict: true }), /p256verify/)
	})

	it('leaves the fork at its starting state', async () => {
		const fork = await forkChain(createZevmEngine, { url: url('cancun') })
		const control = createZevmEngine({ chainId: fork.chainId, hardfork: 'cancun', fork: { url: url('cancun') } })
		for (const request of [
			{ method: 'eth_blockNumber' },
			{ method: 'eth_getTransactionCount', params: [`0x${'0'.repeat(40)}`, 'latest'] },
		])
			assert.equal(await fork.engine.request(request), await control.request(request))
		await Promise.all([fork.engine.close(), control.close()])
	})

	for (const [name, message] of Object.entries({
		unsupported: /method not supported/,
		empty: /unusable result/,
		truncated: /unusable result/,
		allOnes: /built-in controls/,
		allZero: /built-in controls/,
		http500: /HTTP 500/,
	})) {
		it(`fails closed instead of guessing when the upstream answer is ${name}`, async () => {
			await assert.rejects(forkChain(createZevmEngine, { url: url(name) }), message)
		})
	}

	it('fails closed when the upstream hangs', async () => {
		await assert.rejects(forkChain(createZevmEngine, { url: url('hang'), timeout: 100 }), { name: 'TimeoutError' })
	})
})

describe('negative controls', () => {
	it('today, an Osaka or London chain is forked with silently wrong rules', async () => {
		for (const name of /** @type {const} */ (['london', 'osaka'])) {
			const engine = createZevmEngine({ chainId: CHAINS[name].chainId, fork: { url: url(name) } })
			const [local, remote] = await Promise.all([runWorkload(engine.request), runWorkload(httpRequest(url(name)))])
			assert.ok(local.some((result, i) => result !== remote[i]))
			const divergent = diffFingerprints(await readFingerprint(engine.request), expectedFingerprint(name))
			assert.ok(divergent.length > 0, 'the parity check must detect the wrong hardfork')
			await engine.close()
		}
	})

	it('controls agree on every chain and rule-dependent cases differ on some', async () => {
		const outcomes = await Promise.all(Object.keys(CHAINS).map((name) => runWorkload(httpRequest(url(name)))))
		WORKLOAD.forEach(({ name }, i) => {
			const distinct = new Set(outcomes.map((outcome) => outcome[i])).size
			assert.equal(distinct === 1, name.endsWith('(control)'), name)
		})
	})

	it('a starved probe is rejected, not read as an old hardfork', async () => {
		const engine = createZevmEngine({ hardfork: 'osaka' })
		await assert.rejects(async () =>
			decodeFingerprint(
				await engine.request({ method: 'eth_call', params: [{ data: PROBE, gas: '0x30d40' }, 'latest'] }),
			),
		)
		await engine.close()
	})
})

describe('matching', () => {
	it("follows the engine's independent mainnet activation schedule", async () => {
		for (const [timestamp, hardfork] of /** @type {const} */ ([
			[1_700_000_000, 'shanghai'],
			[1_720_000_000, 'cancun'],
			[1_750_000_000, 'prague'],
			[1_764_798_550, 'prague'],
			[1_764_798_551, 'osaka'],
		])) {
			const engine = createZevmEngine({ chainId: 1 })
			await engine.request({ method: 'evm_setNextBlockTimestamp', params: [timestamp] })
			await engine.request({ method: 'evm_mine' })
			assert.equal(matchHardfork(await readFingerprint(engine.request)).hardfork, hardfork)
			await engine.close()
		}
	})

	it('maps each expected fingerprint to its own hardfork', () => {
		for (const fork of new Set(FEATURES.map((feature) => feature.fork)))
			assert.deepEqual(matchHardfork(expectedFingerprint(fork)).divergent, [])
	})

	it('tolerates a missing rule on an otherwise newer chain', () => {
		const match = matchHardfork({ ...expectedFingerprint('prague'), BLOBBASEFEE: false })
		assert.equal(match.hardfork, 'prague')
		assert.deepEqual(match.divergent, ['BLOBBASEFEE'])
	})

	it('embeds a genuine P-256 signature', () => {
		const bytes = Buffer.from(P256_VECTOR, 'hex')
		const [x, y] = [bytes.subarray(96, 128), bytes.subarray(128)].map((part) => part.toString('base64url'))
		const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' })
		assert.ok(
			verify('sha256', Buffer.from('PORT-4150 p256 probe'), { key, dsaEncoding: 'ieee-p1363' }, bytes.subarray(32, 96)),
		)
	})
})
