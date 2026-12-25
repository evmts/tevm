import { type ChildProcess, fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Hex, toHex } from 'viem'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryClient } from './createMemoryClient.js'

type Mode = 'healthy' | 'http-503' | 'rate-limit' | 'disconnect'

// Seeded by the upstream fixture with balance 42, nonce 7 and code returning storage slot 0 (42).
const warm = '0x0000000000000000000000000000000000000123'
const cold = '0x0000000000000000000000000000000000000456'
const untouched = '0x0000000000000000000000000000000000000789'
const local = '0x00000000000000000000000000000000000000aa'
// Dev account 1: account 0 is the default block producer and would get its own priority fee back.
const sender = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'
const word = (value: number) => toHex(value, { size: 32 })

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const startUpstream = async () => {
	const child: ChildProcess = fork(new URL('../../node/fixtures/fork-outage-server.cjs', import.meta.url), {
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
	})
	cleanups.push(async () => {
		if (child.exitCode !== null) return
		const exited = once(child, 'exit')
		child.kill('SIGTERM')
		await exited
	})
	const [{ url }] = await once(child, 'message')
	/** Switch modes and return how many upstream requests failed in the previous mode. */
	const setMode = async (mode: Mode): Promise<number> => {
		const echoed = once(child, 'message')
		child.send(mode)
		const [report] = await echoed
		expect(report.mode).toBe(mode)
		return report.failed
	}
	const connect = (cacheDir?: string) => {
		const client = createMemoryClient({
			fork: { url, blockNumber: 1, ...(cacheDir === undefined ? {} : { cacheDir }) },
		})
		cleanups.push(() => client.tevmClose())
		return client
	}
	return { setMode, connect }
}

/** Resolve to the JSON-RPC code of a rejection; a request that succeeds is a test failure. */
const rejectionCode = async (operation: Promise<unknown>): Promise<unknown> => {
	const outcome = await operation.then(
		(value) => ({ value }),
		(error: unknown) => ({ error }),
	)
	if (!('error' in outcome)) throw new Error(`expected a rejection, received ${String(outcome.value)}`)
	return (outcome.error as { code?: unknown }).code
}

describe('fork upstream outage', () => {
	it.each(['http-503', 'rate-limit', 'disconnect'] as const)(
		'rejects unknown remote state during %s, keeps known state readable, and recovers on the same client',
		async (outage) => {
			const { setMode, connect } = await startUpstream()
			const client = connect()
			await client.tevmReady()
			expect(await client.getBalance({ address: warm })).toBe(42n)
			await client.tevmSetAccount({ address: local, balance: 5n })
			await setMode(outage)

			// Substituting an empty account would make a funded contract look like an unused address.
			const coldReads = () => [
				client.getBalance({ address: cold }),
				client.getTransactionCount({ address: cold }),
				client.getCode({ address: cold }),
				client.getStorageAt({ address: cold, slot: word(0) }),
			]
			for (const code of await Promise.all(coldReads().map(rejectionCode))) expect(code).toBeLessThan(0)

			// The outage is confined to the remote reads: fetched and local state still resolve.
			expect(await client.getBalance({ address: warm })).toBe(42n)
			expect(await client.getBalance({ address: local })).toBe(5n)
			expect(await client.getBlockNumber()).toBe(1n)

			expect(await setMode('healthy')).toBeGreaterThan(0)
			// Neither the failure nor a default value was cached for the accounts that failed.
			expect(await Promise.all(coldReads())).toEqual([42n, 7, '0x60005460005260206000f3', word(42)])
			expect((await client.tevmCall({ to: cold })).rawData).toBe(word(42))
			expect(await client.getBalance({ address: untouched })).toBe(42n)
			expect(await client.getBalance({ address: local })).toBe(5n)
		},
	)

	it('leaves the chain untouched when a transaction or block fails, then applies the retry exactly once', async () => {
		const { setMode, connect } = await startUpstream()
		const client = connect()
		await client.tevmReady()
		const funds = 10n ** 18n
		await client.tevmSetAccount({ address: sender, balance: funds, nonce: 0n })
		const chainState = async () => ({
			block: await client.getBlockNumber(),
			balance: await client.getBalance({ address: sender }),
			nonce: await client.getTransactionCount({ address: sender }),
			pool: await client.getTxpoolStatus(),
		})
		const before = await chainState()
		expect(before).toEqual({ block: 1n, balance: funds, nonce: 0, pool: { pending: 0, queued: 0 } })
		// Explicit gas skips estimation, so the failure happens while executing the transaction.
		const transfer = () =>
			client.request({
				method: 'eth_sendTransaction',
				params: [{ from: sender, to: cold, value: '0x3', gas: '0x186a0' }],
			}) as Promise<Hex>

		await setMode('http-503')
		expect(await rejectionCode(transfer())).toBeLessThan(0)
		expect(await rejectionCode(client.tevmMine())).toBeLessThan(0)
		// A consumed nonce, charged fee, queued transaction or half-mined block would corrupt the retry.
		expect(await chainState()).toEqual(before)

		expect(await setMode('healthy')).toBeGreaterThan(0)
		expect(await chainState()).toEqual(before)
		const receipt = await client.getTransactionReceipt({ hash: await transfer() })
		expect(receipt).toMatchObject({ status: 'success', blockNumber: 2n })
		// The transfer lands on top of the remote balance, not on an account assumed to be empty.
		expect(await client.getBalance({ address: cold })).toBe(45n)
		expect(await client.getStorageAt({ address: cold, slot: word(0) })).toBe(word(42))
		expect(await chainState()).toEqual({
			block: 2n,
			balance: funds - 3n - receipt.gasUsed * receipt.effectiveGasPrice,
			nonce: 1,
			pool: { pending: 0, queued: 0 },
		})
		await client.tevmMine()
		expect(await client.getBlockNumber()).toBe(3n)
	})

	it('serves only successful reads from the disk cache while the upstream is down', async () => {
		const { setMode, connect } = await startUpstream()
		const cacheDir = await mkdtemp(join(tmpdir(), 'tevm-fork-outage-'))
		cleanups.push(() => rm(cacheDir, { recursive: true, force: true }))
		const first = connect(cacheDir)
		expect(await first.getBalance({ address: warm })).toBe(42n)
		await setMode('rate-limit')
		expect(await rejectionCode(first.getBalance({ address: cold }))).toBeLessThan(0)
		await first.tevmClose()

		// A restarted process works offline for what was fetched, without inventing what was not.
		const offline = connect(cacheDir)
		expect(await offline.getBalance({ address: warm })).toBe(42n)
		expect(await rejectionCode(offline.getBalance({ address: cold }))).toBeLessThan(0)
		await offline.tevmClose()

		// The persisted cache must not replay the upstream's error after it recovers.
		expect(await setMode('healthy')).toBeGreaterThan(0)
		const recovered = connect(cacheDir)
		expect(await recovered.getBalance({ address: cold })).toBe(42n)
	})
})
