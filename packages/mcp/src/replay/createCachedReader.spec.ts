import { expect, it } from 'vitest'
import { createCachedReader } from './createCachedReader.js'

const address = '0x00000000000000000000000000000000000000AA'

it('shares reads, reports failures, and reads a failed value again', async () => {
	let calls = 0
	const reader = createCachedReader({
		account: async () => {
			if (++calls === 1) throw new Error('HTTP 429')
			return { balance: '0x1', nonce: '0x0', code: '0x' }
		},
		storage: async () => '0x0',
	})
	await expect(reader.account(address)).rejects.toThrow('HTTP 429')
	expect(() => reader.assertComplete()).toThrow(/account 0x0{38}aa: HTTP 429/)
	reader.forgetFailures()
	expect(() => reader.assertComplete()).not.toThrow()
	const both = await Promise.all([reader.account(address), reader.account(address.toLowerCase() as `0x${string}`)])
	expect(both[0]).toEqual({ balance: '0x1', nonce: '0x0', code: '0x' })
	expect(calls).toBe(2)
	expect(reader.reads()).toBe(1)
})
