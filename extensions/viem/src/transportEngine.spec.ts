import type { RpcClient } from '@tevm/actions'
import { expect, it, vi } from 'vitest'
import { tevmViemExtension } from './tevmViemExtension.js'

it('sends actions to the in-process engine of the transport, not through the viem client', async () => {
	const engine = vi.fn(async () => '0x01')
	const client = vi.fn(async () => {
		throw new Error('the viem client must not carry engine requests')
	})
	const extended = tevmViemExtension()({ request: client, transport: { tevm: { request: engine } } } as never)
	await expect(extended.tevm.dumpState()).resolves.toBe('0x01')
	expect(engine).toHaveBeenCalledOnce()
	expect(client).not.toHaveBeenCalled()
	const plain = vi.fn(async () => '0x02') as unknown as RpcClient['request']
	await expect(tevmViemExtension()({ request: plain, transport: {} } as never).tevm.dumpState()).resolves.toBe('0x02')
})
