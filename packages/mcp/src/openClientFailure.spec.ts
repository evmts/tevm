import { afterEach, expect, it, vi } from 'vitest'

const close = vi.fn(async () => {
	throw new Error('close failed')
})
vi.mock('@tevm/memory-client', () => ({
	createMemoryClient: () => ({
		tevmReady: async () => {
			throw new Error('engine did not start')
		},
		tevmClose: close,
	}),
}))
afterEach(() => vi.clearAllMocks())

it('reports why a session failed to start even when closing its engine also fails', async () => {
	const { createSessionManager } = await import('./createSessionManager.js')
	const sessions = createSessionManager({ maximumSessions: 1 })
	// The second attempt proves that the failure released the only slot.
	for (let attempt = 1; attempt <= 2; attempt++) {
		await expect(sessions.createLocal()).rejects.toThrow('engine did not start')
		expect(close).toHaveBeenCalledTimes(attempt)
	}
})
