import { createZevmEngine } from '@tevm/node'
import { describe, expect, it, vi } from 'vitest'
import { createFullClient } from './createFullClient.js'

// ESM exports are immutable. Record the factory arguments while running the real engine.
vi.mock(import('@tevm/node'), { spy: true })

describe('createFullClient', () => {
	it('requires a non-empty datadir path without NUL bytes', () => {
		expect(() => createFullClient(null as never)).toThrow('createFullClient requires a non-empty datadir path')
		expect(() => createFullClient([] as never)).toThrow('createFullClient requires a non-empty datadir path')
		expect(() => createFullClient({ datadir: '' })).toThrow('createFullClient requires a non-empty datadir path')
		expect(() => createFullClient({ datadir: '   ' })).toThrow('createFullClient requires a non-empty datadir path')
		expect(() => createFullClient({ datadir: '/tmp/bad\0dir' })).toThrow(
			'createFullClient requires a non-empty datadir path',
		)
	})

	it('wires flat_lsm defaults and forwards JSON-RPC requests through an injected backend', async () => {
		let closed = false
		const seen: string[] = []
		const client = createFullClient({
			datadir: '/tmp/tevm-full-spec',
			cacheMb: 128,
			backend: {
				rpc(raw) {
					const parsed = JSON.parse(raw)
					seen.push(parsed.method)
					if (parsed.method === 'eth_chainId') {
						return JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: '0x7a69' })
					}
					if (parsed.method === 'eth_blockNumber') {
						return JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: '0x2a' })
					}
					return JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: null })
				},
				close() {
					closed = true
				},
			},
		})
		try {
			expect(client.name).toBe('TEVM Full Client')
			expect(client.key).toBe('tevm-full')
			expect(createZevmEngine).toHaveBeenLastCalledWith(
				expect.objectContaining({
					datadir: '/tmp/tevm-full-spec',
					cacheMb: 128,
					storageEngine: 'flat_lsm',
					allowEngineMethods: true,
				}),
			)
			expect(await client.getBlockNumber()).toBe(42n)
			expect(seen).toContain('eth_blockNumber')
		} finally {
			await client.tevmClose()
		}
		expect(closed).toBe(true)
	})
})

describe('createFullClient', () => {
	it('rejects an options object with no datadir', () => {
		expect(() => Reflect.apply(createFullClient, undefined, [{}])).toThrow(
			'createFullClient requires a non-empty datadir path without NUL bytes',
		)
	})
})
