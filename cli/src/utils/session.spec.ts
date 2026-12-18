import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
	getSessionPath,
	parseSessionBlockNumber,
	readSession,
	restoreSessionBlockNumber,
	writeSession,
} from './session.js'

describe('CLI sessions', () => {
	it('persists and restores a pinned fork session', () => {
		const directory = mkdtempSync(path.join(tmpdir(), 'tevm-cli-session-'))
		const session = {
			version: 2 as const,
			name: 'optimism',
			forkUrl: 'https://mainnet.optimism.io',
			forkBlock: '123',
			updatedAt: '2026-07-27T00:00:00.000Z',
			state: '0x00' as const,
		}
		const written = writeSession(session, directory)
		expect(written).toBe(getSessionPath('optimism', directory))
		expect(readSession('optimism', directory)).toEqual(session)
		expect(JSON.parse(readFileSync(written, 'utf8'))).toEqual(session)
	})

	it('returns undefined for a missing session', () => {
		const directory = mkdtempSync(path.join(tmpdir(), 'tevm-cli-session-'))
		expect(readSession('missing', directory)).toBeUndefined()
	})

	it('rejects path traversal', () => {
		expect(() => getSessionPath('../escape', '/tmp')).toThrow('Session names')
	})

	it('validates session block numbers', () => {
		expect(parseSessionBlockNumber('123', 'forkBlock')).toBe(123n)
		expect(() => parseSessionBlockNumber('-1', 'blockNumber')).toThrow('non-negative decimal')
		expect(() => parseSessionBlockNumber('0x10', 'forkBlock')).toThrow('non-negative decimal')
	})

	it('opens an uninitialized zero-height fork without rewinding its pinned root', async () => {
		const session = {
			version: 2 as const,
			name: 'legacy',
			forkUrl: 'http://localhost:8545',
			forkBlock: '123',
			blockNumber: '0',
			updatedAt: '',
		}
		const client = {
			getBlockNumber: async () => 123n,
			tevmMine: async () => {
				throw new Error('Unexpected mining during initialization')
			},
		}
		await restoreSessionBlockNumber(client, session)
		await expect(restoreSessionBlockNumber(client, { ...session, state: '0x01' })).rejects.toThrow('behind')
	})

	it('restores a persisted block height by mining the difference', async () => {
		const calls: Array<{ blocks: number; interval: number }> = []
		await restoreSessionBlockNumber(
			{
				getBlockNumber: async () => 2n,
				tevmMine: async (params) => {
					calls.push(params)
				},
			},
			{
				version: 2,
				name: 'local',
				blockNumber: '5',
				updatedAt: '2026-07-27T00:00:00.000Z',
			},
		)
		expect(calls).toEqual([{ blocks: 3, interval: 1 }])
	})
})
