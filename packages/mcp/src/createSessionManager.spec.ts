import { expect, it } from 'vitest'
import { createSessionManager } from './createSessionManager.js'

it('releases the native engine when a session closes', async () => {
	const sessions = createSessionManager()
	const { handle } = await sessions.createLocal()
	const client = sessions.get(handle)
	expect(await sessions.close(handle)).toBe(true)
	expect(await sessions.close(handle)).toBe(false)
	expect(sessions.size()).toBe(0)
	await expect(client.transport.tevm.request({ method: 'eth_blockNumber' })).rejects.toThrow(/closed/i)
})

it('caps the ISO expiry of sessions with a very large idle lifetime', async () => {
	const sessions = createSessionManager({ idleTtlMs: Number.MAX_SAFE_INTEGER })
	try {
		const { handle, expiresAt } = await sessions.createLocal()
		expect(expiresAt).toBe('+275760-09-13T00:00:00.000Z')
		expect(await sessions.close(handle)).toBe(true)
	} finally {
		await sessions.closeAll()
	}
})

it('releases capacity when the clock fails during registration', async () => {
	let reads = 0
	const sessions = createSessionManager({
		maximumSessions: 1,
		now: () => {
			if (++reads === 2) throw new Error('clock unavailable')
			return 0
		},
	})
	try {
		await expect(sessions.createLocal()).rejects.toThrow('clock unavailable')
		expect(sessions.size()).toBe(0)
		const { handle } = await sessions.createLocal()
		expect(await sessions.close(handle)).toBe(true)
	} finally {
		await sessions.closeAll()
	}
})

it('expires idle engines and makes capacity available again', async () => {
	let now = 0
	const sessions = createSessionManager({ now: () => now, idleTtlMs: 10, maximumSessions: 1 })
	const { handle } = await sessions.createLocal()
	const client = sessions.get(handle)
	await expect(sessions.createLocal()).rejects.toThrow('Session limit reached')
	now = 11
	expect(sessions.size()).toBe(0)
	expect(() => sessions.get(handle)).toThrow('Unknown or expired')
	await expect(client.transport.tevm.request({ method: 'eth_blockNumber' })).rejects.toThrow(/closed/i)
	const replacement = await sessions.createLocal()
	await sessions.close(replacement.handle)
})

it('reserves capacity before starting local or fork setup', async () => {
	const sessions = createSessionManager({ maximumSessions: 1 })
	try {
		const first = sessions.createLocal()
		await expect(sessions.createFork({ url: 'http://127.0.0.1:1' })).rejects.toThrow('Session limit reached')
		await first
		expect(sessions.size()).toBe(1)
	} finally {
		await sessions.closeAll()
	}
})

it('closes established and in-flight sessions at shutdown', async () => {
	const sessions = createSessionManager()
	const { handle } = await sessions.createLocal()
	const engine = sessions.get(handle).transport.tevm
	const starting = sessions.createLocal()
	const result = Promise.allSettled([starting])
	await sessions.closeAll()
	expect((await result)[0].status).toBe('rejected')
	expect(sessions.size()).toBe(0)
	await expect(engine.request({ method: 'eth_chainId' })).rejects.toThrow(/closed/i)
	const next = await sessions.createLocal()
	await sessions.close(next.handle)
})

it('allows a replacement session after closing one at capacity', async () => {
	const sessions = createSessionManager({ maximumSessions: 1 })
	try {
		const first = await sessions.createLocal()
		expect(sessions.size()).toBe(1)
		await expect(sessions.createLocal()).rejects.toMatchObject({
			name: 'Error',
			message: 'Session limit reached (1). Close an existing session before creating another.',
		})
		expect(await sessions.close(first.handle)).toBe(true)
		const replacement = await sessions.createLocal()
		expect(replacement.handle).not.toBe(first.handle)
		expect(sessions.size()).toBe(1)
	} finally {
		await sessions.closeAll()
	}
})

it('runs the next queued callback after the preceding callback rejects', async () => {
	const sessions = createSessionManager()
	try {
		const { handle } = await sessions.createLocal()
		const order: string[] = []
		const first = sessions.withSession(handle, async () => {
			order.push('first started')
			await Promise.resolve()
			order.push('first failing')
			throw new Error('first failed')
		})
		const second = sessions.withSession(handle, async () => {
			order.push('second started')
			return 'second result'
		})
		expect(await Promise.allSettled([first, second])).toEqual([
			{ status: 'rejected', reason: new Error('first failed') },
			{ status: 'fulfilled', value: 'second result' },
		])
		expect(order).toEqual(['first started', 'first failing', 'second started'])
	} finally {
		await sessions.closeAll()
	}
})

it('rejects fractional and unsafe session limits', () => {
	expect(() => createSessionManager({ maximumSessions: 1.5 })).toThrow(RangeError)
	expect(() => createSessionManager({ maximumSessions: Number.MAX_SAFE_INTEGER + 1 })).toThrow(RangeError)
})
