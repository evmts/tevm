import type { ZevmLightBackend } from '@tevm/node'
import { expect, it, vi } from 'vitest'
import { createLightClient } from './createLightClient.js'

it('never sends a waiting request to a backend that closed during a first sync that still succeeds', async () => {
	const synced = Promise.withResolvers<void>()
	const rpc = vi.fn(async () => '{"jsonrpc":"2.0","id":1,"result":"0x1"}')
	const close = vi.fn()
	const backend = { rpc, close, sync: () => synced.promise, status: () => ({}) } as never as ZevmLightBackend
	const client = createLightClient({ backend, autoSync: true } as never)
	const waiting = client.getChainId()
	const rejected = expect(waiting).rejects.toThrow('engine is closed')
	// Let the request reach the backend adapter, where it waits for the first sync.
	await new Promise((resolve) => setTimeout(resolve, 10))
	const closed = client.tevmClose()
	synced.resolve()
	await Promise.all([rejected, closed])
	expect(rpc).not.toHaveBeenCalled()
	expect(close).toHaveBeenCalledOnce()
})
