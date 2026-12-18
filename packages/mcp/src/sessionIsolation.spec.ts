import { expect, it } from 'vitest'
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'

const address = '0x0000000000000000000000000000000000000b0b'

it.each([false, true])('isolates concurrent calls across snapshot restoration (bundle throws %s)', async (fails) => {
	const sessions = createSessionManager()
	try {
		const { handle: session } = await sessions.createLocal()
		const client = sessions.get(session)
		const events: string[] = []
		const concurrent: Promise<unknown>[] = []
		client.transport.tevm.events.on('response', ({ request }) => {
			// Bundle prefunding also accesses the default sender's balance.
			if (request.method === 'evm_revert' || request.params?.[0] === address) events.push(request.method)
			if (request.method !== 'evm_snapshot') return
			concurrent.push(
				executeTool('evm_set_account', { session, address, balance: '42' }, sessions),
				executeTool('evm_get_account', { session, address }, sessions),
			)
		})
		const calls = fails ? [{ to: address, signature: 'f(uint256)' }] : [{ to: address, value: '1', data: '0x' }]
		const bundle = executeTool('evm_simulate_bundle', { session, calls }, sessions)
		if (fails) await expect(bundle).rejects.toThrow(/No overload/)
		else await expect(bundle).resolves.toMatchObject({ allSucceeded: true, stateReverted: true })
		const [written, read] = await Promise.all(concurrent)
		expect(written).toMatchObject({ updated: true })
		expect(read).toMatchObject({ balance: '42' })
		expect(events.indexOf('evm_revert')).toBeGreaterThan(-1)
		expect(events.indexOf('anvil_setBalance')).toBeGreaterThan(events.indexOf('evm_revert'))
		expect(events.indexOf('zevm_getAccount')).toBeGreaterThan(events.indexOf('anvil_setBalance'))
		expect(await client.getBalance({ address })).toBe(42n)
	} finally {
		await sessions.closeAll()
	}
})

it.each(['close', 'closeAll'])(
	'defers %s until accepted work completes and keeps other sessions independent',
	async (mode) => {
		let now = 0
		const sessions = createSessionManager({ now: () => now, idleTtlMs: 10 })
		const { handle: session } = await sessions.createLocal()
		const barrier = Promise.withResolvers<void>()
		try {
			const busy = sessions.runExclusive(session, () => barrier.promise)
			const accepted = executeTool('evm_mine', { session }, sessions)
			now = 12
			expect(sessions.size()).toBe(1)
			const { handle: other } = await sessions.createLocal()
			await expect(executeTool('evm_mine', { session: other }, sessions)).resolves.toMatchObject({ blockNumber: '1' })
			const closing = mode === 'close' ? executeTool('evm_close_session', { session }, sessions) : sessions.closeAll()
			await expect(executeTool('evm_mine', { session }, sessions)).rejects.toThrow(/closed|closing/)
			barrier.resolve()
			await busy
			await expect(accepted).resolves.toMatchObject({ blockNumber: '1' })
			await closing
			expect(() => sessions.get(session)).toThrow('Unknown or expired')
		} finally {
			barrier.resolve()
			await sessions.closeAll()
		}
	},
)
