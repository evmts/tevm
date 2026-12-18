import { describe, expect, it } from 'vitest'
import { dealErc20 } from './dealErc20.js'
import { defaultSender } from './defaultSender.js'
import { SnapshotRestoreError } from './SnapshotRestoreError.js'
import { withSnapshot } from './withSnapshot.js'

const fakeClient = (answers: Record<string, unknown>) =>
	({
		transport: {
			tevm: { request: async ({ method }: { method: string }) => answers[method] },
		},
	}) as never

describe('snapshot helpers', () => {
	it('throws when the engine cannot restore a snapshot', async () => {
		const client = fakeClient({ evm_snapshot: '0x7', evm_revert: false })
		await expect(withSnapshot(client, async () => 'work')).rejects.toThrow('Snapshot 0x7 could not be restored')
	})

	it('returns the work result after restoring', async () => {
		const client = fakeClient({ evm_snapshot: '0x7', evm_revert: true })
		expect(await withSnapshot(client, async (id) => `ran in ${id}`)).toBe('ran in 0x7')
	})

	it('requires a developer account for calls without a sender', async () => {
		await expect(defaultSender(fakeClient({ eth_accounts: [] }))).rejects.toThrow(/no developer accounts/)
	})
})

describe('withSnapshot failure path', () => {
	it('restores the snapshot and rethrows when the work fails', async () => {
		const calls: string[] = []
		const client = {
			transport: {
				tevm: {
					request: async ({ method }: { method: string }) => {
						calls.push(method)
						return method === 'evm_snapshot' ? '0x1' : true
					},
				},
			},
		} as never
		await expect(
			withSnapshot(client, async () => {
				throw new Error('work failed')
			}),
		).rejects.toThrow('work failed')
		expect(calls).toEqual(['evm_snapshot', 'evm_revert'])
	})
})

describe('withSnapshot restore failures', () => {
	const client = (revert: (calls: string[]) => Promise<unknown>) => {
		const calls: string[] = []
		return {
			calls,
			client: {
				transport: {
					tevm: {
						request: async ({ method }: { method: string }) => {
							calls.push(method)
							return method === 'evm_snapshot' ? '0x2' : revert(calls)
						},
					},
				},
			} as never,
		}
	}

	it('keeps the work error as the cause when the restore also fails', async () => {
		const workError = new Error('work failed')
		const { client: failing } = client(async () => false)
		const error = await withSnapshot(failing, async () => {
			throw workError
		}).catch((caught) => caught)
		expect(error).toBeInstanceOf(SnapshotRestoreError)
		expect(error.cause).toBe(workError)
		expect(error.snapshotId).toBe('0x2')
		expect(error.message).toMatch(
			/Snapshot 0x2 could not be restored \(.*evicted.*\); the work had already failed: work failed/,
		)
	})

	it('reports an engine failure during revert as a SnapshotRestoreError', async () => {
		const { client: throwing } = client(async () => {
			throw new Error('engine closed')
		})
		const error = await withSnapshot(throwing, async () => 'ok').catch((caught) => caught)
		expect(error).toBeInstanceOf(SnapshotRestoreError)
		expect(error.message).toBe('Snapshot 0x2 could not be restored (engine closed)')
		expect(error.cause).toBeUndefined()
		const { client: rejecting } = client(() => Promise.reject('gone'))
		const second = await withSnapshot(rejecting, async () => {
			throw 'plain'
		}).catch((caught) => caught)
		expect(second.message).toBe('Snapshot 0x2 could not be restored (gone); the work had already failed: plain')
	})
})

describe('dealErc20 final write', () => {
	it('restores the previous storage word when balanceOf does not read the write back', async () => {
		const word = (value: bigint) => `0x${value.toString(16).padStart(64, '0')}`
		const writes: string[] = []
		let reads = 0
		const answers: Record<string, (params: any[]) => unknown> = {
			evm_snapshot: () => '0x1',
			evm_revert: () => true,
			eth_getStorageAt: () => word(9n),
			anvil_setStorageAt: (params) => {
				writes.push(params[2])
				return true
			},
			eth_call: () => {
				reads += 1
				if (reads === 1) return word(5n)
				return reads <= 3 ? writes.at(-1) : word(7n)
			},
		}
		const client = {
			transport: { tevm: { request: async ({ method, params }: any) => answers[method]?.(params) } },
		} as never
		const token = '0x00000000000000000000000000000000000000aa'
		const holder = '0x00000000000000000000000000000000000000bb'
		await expect(dealErc20(client, { token, holder, amount: '5', slot: '0' })).rejects.toThrow(
			/but balanceOf returned 7/,
		)
		expect(writes).toEqual([`0x${'aa'.repeat(32)}`, `0x${'55'.repeat(32)}`, word(5n), word(9n)])
		await expect(dealErc20(client, { token, holder, amount: (2n ** 256n).toString() })).rejects.toThrow(
			/must be a uint256/,
		)
	})
})
