import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { executeDirectAction } from './execute-direct-action.js'
import { initializeServer } from './server.js'
import { getSessionPath, readSession, withSessionLock, writeSession } from './session.js'

const originalSessionDir = process.env['TEVM_SESSION_DIR']

afterEach(() => {
	if (originalSessionDir === undefined) delete process.env['TEVM_SESSION_DIR']
	else process.env['TEVM_SESSION_DIR'] = originalSessionDir
})

describe('CLI direct action execution and session locking', () => {
	it('forks an upstream server at height > 0 and executes follow-up session commands cleanly (CLI-01)', async ({
		onTestFinished,
	}) => {
		const dir = mkdtempSync(path.join(tmpdir(), 'tevm-fork-session-'))
		onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
		process.env['TEVM_SESSION_DIR'] = dir

		const { client: upstreamClient, server: upstreamServer } = await initializeServer({
			port: 0,
			host: '127.0.0.1',
			chainId: '31337',
			forkBlockNumber: 'latest',
			loggingLevel: 'silent',
			verbose: false,
		})
		onTestFinished(async () => {
			await new Promise<void>((resolve) => {
				upstreamServer.close(() => resolve())
				upstreamServer.closeAllConnections?.()
			})
			await upstreamClient.tevmClose()
		})

		await upstreamClient.tevmMine({ blocks: 3, interval: 1 })
		expect(await upstreamClient.getBlockNumber()).toBe(3n)

		const { port } = upstreamServer.address() as AddressInfo
		const forkUrl = `http://127.0.0.1:${port}`

		writeSession({
			version: 2,
			name: 'forked',
			forkUrl,
			forkBlock: '3',
			blockNumber: '3',
			updatedAt: new Date().toISOString(),
		})

		const initialHeight = await executeDirectAction(
			{
				actionName: 'getBlockNumber',
				createParams: () => ({}),
				executeAction: (client) => client.getBlockNumber(),
			},
			{ session: 'forked', run: true },
		)
		expect(initialHeight).toBe(3n)

		// Read-only action should NOT rewrite the session state blob
		expect(readSession('forked')?.state).toBeUndefined()

		// Mutating action mines 2 more blocks and persists updated blockNumber = 5
		await executeDirectAction(
			{
				actionName: 'mine',
				createParams: () => ({ blocks: 2, interval: 1 }),
				executeAction: (client, params) => client.tevmMine(params),
			},
			{ session: 'forked', run: true },
		)
		expect(readSession('forked')?.blockNumber).toBe('5')

		const afterHeight = await executeDirectAction(
			{
				actionName: 'getBlockNumber',
				createParams: () => ({}),
				executeAction: (client) => client.getBlockNumber(),
			},
			{ session: 'forked', run: true },
		)
		expect(afterHeight).toBe(5n)
	}, 30_000)

	it('dispatches state-mutating commands directly to a live --rpc server instead of a throwaway fork (CLI-06)', async ({
		onTestFinished,
	}) => {
		const { client: liveClient, server: liveServer } = await initializeServer({
			port: 0,
			host: '127.0.0.1',
			chainId: '31337',
			forkBlockNumber: 'latest',
			loggingLevel: 'silent',
			verbose: false,
		})
		onTestFinished(async () => {
			await new Promise<void>((resolve) => {
				liveServer.close(() => resolve())
				liveServer.closeAllConnections?.()
			})
			await liveClient.tevmClose()
		})

		const { port } = liveServer.address() as AddressInfo
		const rpcUrl = `http://127.0.0.1:${port}`
		const target = '0x00000000000000000000000000000000000000bb' as const

		await executeDirectAction(
			{
				actionName: 'set-account',
				createParams: () => ({ address: target, balance: 123456n }),
				executeAction: (client, params) => client.tevmSetAccount(params),
			},
			{ rpc: rpcUrl, run: true },
		)

		const liveAccount = await liveClient.tevmGetAccount({ address: target })
		expect(liveAccount.balance).toBe(123456n)
	}, 30_000)

	it('rejects conflicting --session + --local, --submit + --queue, and --queue without live server', async () => {
		const dummy = {
			actionName: 'call',
			createParams: () => ({}),
			executeAction: async () => ({}),
		}
		await expect(executeDirectAction(dummy, { submit: true, queue: true })).rejects.toThrow(/--submit or --queue/)
		await expect(executeDirectAction(dummy, { session: 'demo', local: true })).rejects.toThrow(/--session or --local/)
		await expect(executeDirectAction(dummy, { queue: true, session: 'demo' })).rejects.toThrow(/--queue requires/)
		await expect(executeDirectAction(dummy, { queue: true, local: true })).rejects.toThrow(/--queue requires/)
	})

	it('validates session payloads strictly, rejects dot names, and recovers stale locks', async ({ onTestFinished }) => {
		const dir = mkdtempSync(path.join(tmpdir(), 'tevm-session-lock-'))
		onTestFinished(() => rmSync(dir, { recursive: true, force: true }))

		expect(() => getSessionPath('.', dir)).toThrow(/Session names/)
		expect(() => getSessionPath('..', dir)).toThrow(/Session names/)

		const corruptPath = getSessionPath('corrupt', dir)
		writeFileSync(corruptPath, 'null\n')
		expect(() => readSession('corrupt', dir)).toThrow(/Unsupported or invalid/)

		writeFileSync(corruptPath, JSON.stringify({ version: 2, name: 'corrupt', updatedAt: '', state: 'not-hex' }))
		expect(() => readSession('corrupt', dir)).toThrow(/Invalid state hex/)

		// Simulate a stale lock owned by a dead PID
		const lockDir = `${getSessionPath('stale', dir)}.lock`
		mkdirSync(lockDir, { recursive: true })
		writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: 999_999_999, acquiredAt: Date.now() }))

		const result = await withSessionLock('stale', async () => 'recovered', dir)
		expect(result).toBe('recovered')
		expect(existsSync(lockDir)).toBe(false)
	})
})
