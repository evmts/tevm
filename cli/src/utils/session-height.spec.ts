import { describe, expect, it } from 'vitest'
import { restoreSessionBlockNumber } from './session.js'

describe('restoring a saved session height', () => {
	it.each([
		{ current: 5n, target: '5', blocks: [] },
		{ current: 7n, target: '10007', blocks: [10_000] },
		{ current: 7n, target: '20007', blocks: [10_000, 10_000] },
		{ current: 0n, target: '20001', blocks: [10_000, 10_000, 1] },
	])('mines from $current to $target in bounded requests', async ({ current, target, blocks }) => {
		const requests: number[] = []
		await restoreSessionBlockNumber(
			{
				getBlockNumber: async () => current,
				tevmMine: async (params) => {
					expect(params.interval).toBe(1)
					requests.push(params.blocks)
				},
			},
			{ version: 2, name: 'long', blockNumber: target, updatedAt: '' },
		)
		expect(requests).toEqual(blocks)
	})

	it('stops mining if restoring a chunk fails', async () => {
		const requests: number[] = []
		await expect(
			restoreSessionBlockNumber(
				{
					getBlockNumber: async () => 0n,
					tevmMine: async ({ blocks }) => {
						requests.push(blocks)
						if (requests.length === 2) throw new Error('engine stopped')
					},
				},
				{ version: 2, name: 'long', blockNumber: '20001', updatedAt: '' },
			),
		).rejects.toThrow('engine stopped')
		expect(requests).toEqual([10_000, 10_000])
	})
})
