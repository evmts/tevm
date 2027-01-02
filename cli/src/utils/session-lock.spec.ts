import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { type CliSession, getSessionPath, readSession, withSessionLock, writeSession } from './session.js'

function sessionDirectory({ onTestFinished }: TestContext) {
	const directory = mkdtempSync(join(tmpdir(), 'tevm-session-lock-'))
	onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
	return directory
}

type SessionKey = { name: string; directory: string }

async function underLocks<T>(held: SessionKey[], probe: () => Promise<T>): Promise<T> {
	const [first, ...rest] = held
	if (!first) return probe()
	return withSessionLock(first.name, () => underLocks(rest, probe), first.directory, 0)
}

async function probeLocks(keys: SessionKey[], held: SessionKey[]) {
	const admitted: SessionKey[] = []
	for (const key of keys) {
		const attempt = withSessionLock(key.name, async () => admitted.push(key), key.directory, 0)
		if (held.includes(key)) {
			await expect(attempt).rejects.toThrow(`Timed out waiting for lock on session "${key.name}"`)
		} else {
			await attempt
		}
	}
	return admitted
}

describe('CLI session locks', () => {
	it('admits exactly the keys outside each set of held locks', async (context) => {
		const root = sessionDirectory(context)
		const keys = ['left', 'right'].flatMap((folder) =>
			['alpha', 'beta'].map((name) => ({ name, directory: join(root, folder) })),
		)

		// All 16 subsets of the four (directory, name) keys, probing every key without waiting.
		for (let mask = 0; mask < 2 ** keys.length; mask++) {
			const held = keys.filter((_, index) => (mask & (1 << index)) !== 0)
			const available = keys.filter((key) => !held.includes(key))
			// Timeouts must leave the original locks intact, and successful probes must release theirs.
			const passes = await underLocks(held, async () => [await probeLocks(keys, held), await probeLocks(keys, held)])
			expect(passes, `held mask ${mask}`).toEqual([available, available])
		}
	})

	it('hands a waiting reader the committed state even when the writer subsequently rejects', async (context) => {
		const directory = sessionDirectory(context)
		const session = { version: 2, name: 'demo', updatedAt: '', blockNumber: '7' } as const
		writeSession(session, directory)
		const failure = new Error('after commit')
		let reader: Promise<CliSession | undefined> | undefined
		const writer = withSessionLock(
			session.name,
			async () => {
				// The lock must survive suspension until the writer's promise settles.
				await Promise.resolve()
				reader = withSessionLock(session.name, async () => readSession(session.name, directory), directory)
				writeSession({ ...session, blockNumber: '8' }, directory)
				throw failure
			},
			directory,
		)

		await expect(writer).rejects.toBe(failure)
		await expect(reader).resolves.toStrictEqual({ ...session, blockNumber: '8' })
		expect(existsSync(`${getSessionPath(session.name, directory)}.lock`)).toBe(false)
	})

	it('respects a new lock while its owner metadata is still pending', async (context) => {
		const directory = sessionDirectory(context)
		const lock = `${getSessionPath('demo', directory)}.lock`
		mkdirSync(lock)
		await expect(withSessionLock('demo', async () => 'entered', directory, 0)).rejects.toThrow(
			'Timed out waiting for lock on session "demo"',
		)
		expect(existsSync(lock)).toBe(true)
	})

	it.for(['ownerless', 'expired'])('reclaims a stale lock (%s) and releases it on success', async (kind, context) => {
		const directory = sessionDirectory(context)
		const lock = `${getSessionPath('demo', directory)}.lock`
		mkdirSync(lock)
		if (kind === 'ownerless') {
			utimesSync(lock, 0, 0)
		} else {
			writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, acquiredAt: 0 }))
		}

		await expect(withSessionLock('demo', async () => 'recovered', directory, 0)).resolves.toBe('recovered')
		expect(existsSync(lock)).toBe(false)
	})
})
