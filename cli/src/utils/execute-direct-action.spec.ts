import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { keccak256 } from 'viem'
import { expect, it, vi } from 'vitest'
import { executeDirectAction } from './execute-direct-action.js'
import { readSession, writeSession } from './session.js'

it('preserves a queued transaction when a read starts before the queue command saves', async () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'tevm-concurrent-'))
	vi.stubEnv('TEVM_SESSION_DIR', directory)
	try {
		const session = 'shared'
		writeSession({ version: 2, name: session, updatedAt: '' })
		const saved = Promise.withResolvers<void>()
		let read: Promise<unknown> | undefined
		const queued = await executeDirectAction(
			{
				actionName: 'tevmCall',
				createParams: () => ({}),
				executeAction: async (client) => {
					const result = await client.tevmCall({
						to: '0x0000000000000000000000000000000000000b0b',
						value: 7n,
						gas: 21000n,
						addToMempool: true,
					})
					read = executeDirectAction(
						{
							actionName: 'getBlockNumber',
							createParams: () => ({}),
							executeAction: async (reader) => {
								await saved.promise
								return reader.getBlockNumber()
							},
						},
						{ session },
					)
					return result
				},
			},
			{ session, queue: true },
		)
		saved.resolve()
		await read
		expect(readSession(session)?.pendingTransactions?.map((raw) => keccak256(raw))).toEqual([
			(queued as { txHash: string }).txHash,
		])
	} finally {
		vi.unstubAllEnvs()
		rmSync(directory, { recursive: true, force: true })
	}
})

it('releases the session lock after a failed read', async () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'tevm-failed-read-'))
	vi.stubEnv('TEVM_SESSION_DIR', directory)
	try {
		const action = {
			actionName: 'getBlockNumber' as const,
			createParams: () => ({}),
			executeAction: async () => 0n,
		}
		await expect(executeDirectAction(action, { session: 'missing' })).rejects.toThrow('does not exist')
		expect(readdirSync(directory)).toEqual([])
	} finally {
		vi.unstubAllEnvs()
		rmSync(directory, { recursive: true, force: true })
	}
})
