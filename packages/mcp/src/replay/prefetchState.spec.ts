import type { Address, Hex } from 'viem'
import { expect, it } from 'vitest'
import { createCachedReader } from './createCachedReader.js'
import { prefetchState } from './prefetchState.js'

const block = {
	number: '0x10',
	timestamp: '0x2000',
	coinbase: '0x0000000000000000000000000000000000000001',
	gasLimit: '0x1c9c380',
	baseFeePerGas: '0x0',
	prevRandao: '0x00',
	parentHash: '0x01',
	parent: {},
} as const
const token: Address = `0x${'cc'.repeat(20)}`
const slot: Hex = `0x${'0'.repeat(63)}7`
const transaction = { from: `0x${'aa'.repeat(20)}`, to: token, data: '0x', value: '0x0', gas: '0x5208' } as const

const setup = (fail: string[] = []) => {
	const read: string[] = []
	const load = async <T>(key: string, value: T) => {
		read.push(key)
		if (fail.includes(key)) throw new Error('HTTP 503')
		return value
	}
	const reader = createCachedReader({
		account: (address) => load(address, { balance: '0x0', nonce: '0x0', code: '0x' } as const),
		storage: (address, key) => load(`${address}:${key}`, key),
	})
	return { read, reader }
}

it('reads listed state and the state of system contracts once', async () => {
	const { read, reader } = setup()
	const accessList = async () => [{ address: token, storageKeys: [slot] }]
	await prefetchState({ reader, accessList, block }, [transaction, transaction])
	expect(read).toContain(transaction.from)
	expect(read).toContain(`${token}:${slot}`)
	expect(new Set(read).size).toBe(read.length)
	// 0x2000 % 8191 is 1, and EIP-4788 keeps its root 8,191 slots later, at 0x2000.
	expect(read).toContain(`0x000f3df6d732807ef1319fb7b8bb8522d0beac02:0x${'0'.repeat(60)}2000`)
})

it('is only a hint: failures are forgotten and read again later', async () => {
	const { read, reader } = setup([token])
	await prefetchState({ reader, accessList: () => Promise.reject(new Error('unsupported')), block }, [transaction])
	expect(() => reader.assertComplete()).not.toThrow()
	await expect(reader.account(token)).rejects.toThrow('HTTP 503')
	expect(read.filter((key) => key === token)).toHaveLength(2)
})
