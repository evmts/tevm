import { describe, expect, it } from 'vitest'
import { restoreSessionBlockNumber } from './session.js'

type Batch = { blocks: number; interval: number }

function restoreFromHighBase(delta: bigint, tevmMine: (params: Batch) => Promise<unknown>) {
	const current = 2n ** 53n + 1n
	return restoreSessionBlockNumber(
		{ getBlockNumber: async () => current, tevmMine },
		{ version: 2, name: 'high', blockNumber: (current + delta).toString(), updatedAt: '' },
	)
}

describe('session height precision and bounds', () => {
	it.each([0, 1, 2])('preserves every remainder after %i full batches above 2^53', async (fullBatches) => {
		const full = Array.from({ length: fullBatches }, () => ({ blocks: 10_000, interval: 1 }))
		// Construct the target from its quotient and remainder, independently of the mining loop.
		for (let remainder = 0; remainder < 10_000; remainder++) {
			const delta = BigInt(fullBatches * 10_000 + remainder)
			const requests: Batch[] = []
			await restoreFromHighBase(delta, async (params) => requests.push(params))
			const expected = remainder === 0 ? full : [...full, { blocks: remainder, interval: 1 }]
			expect(requests, `difference ${delta}`).toStrictEqual(expected)
		}
	})

	it('leaves the client untouched when only the upstream fork height is saved', async () => {
		const calls: string[] = []
		await restoreSessionBlockNumber(
			{
				getBlockNumber: async () => {
					calls.push('getBlockNumber')
					return 0n
				},
				tevmMine: async () => calls.push('tevmMine'),
			},
			{ version: 2, name: 'fork', forkBlock: '42', updatedAt: '' },
		)
		expect(calls).toEqual([])
	})

	it('waits for each batch to finish before starting the next', async () => {
		const events: string[] = []
		await restoreFromHighBase(10_001n, async ({ blocks }) => {
			events.push(`start ${blocks}`)
			await Promise.resolve()
			events.push(`finish ${blocks}`)
		})
		expect(events).toEqual(['start 10000', 'finish 10000', 'start 1', 'finish 1'])
	})

	it.each([
		{ delta: -1n, reason: 'behind the restored base block' },
		{ delta: 2n ** 53n, reason: 'too large to restore safely' },
	])('rejects a difference of $delta before mining', async ({ delta, reason }) => {
		const requests: number[] = []
		await expect(
			restoreFromHighBase(delta, async ({ blocks }) => {
				requests.push(blocks)
				throw new Error('unexpected mining request')
			}),
		).rejects.toThrow(reason)
		expect(requests).toEqual([])
	})

	it('allows a difference of exactly MAX_SAFE_INTEGER even when the absolute height is larger', async () => {
		const stop = new Error('stop after the first batch')
		const requests: number[] = []
		await expect(
			restoreFromHighBase(BigInt(Number.MAX_SAFE_INTEGER), async ({ blocks }) => {
				requests.push(blocks)
				throw stop
			}),
		).rejects.toBe(stop)
		expect(requests).toEqual([10_000])
	})
})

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
