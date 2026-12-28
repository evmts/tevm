import { describe, expect, it } from 'vitest'
import { FrameTransaction } from './frameTransaction.js'

describe('frame transaction encoding', () => {
	const address = '0x0000000000000000000000000000000000000001'
	const transaction = FrameTransaction.create({
		chainId: 1n,
		nonce: 0n,
		sender: address,
		maxPriorityFeePerGas: 0n,
		maxFeePerGas: 0n,
		frames: [{ mode: 'default', target: address, gasLimit: 1n, data: new Uint8Array() }],
	})
	const bytes = FrameTransaction.serialize(transaction)

	it('round-trips a canonical transaction without changing its bytes', () => {
		const decoded = FrameTransaction.deserialize(bytes)
		expect(decoded).toEqual(transaction)
		expect(FrameTransaction.serialize(decoded)).toEqual(bytes)
	})
	it('rejects trailing bytes', () => {
		expect(() => FrameTransaction.deserialize(Uint8Array.of(...bytes, 0xff))).toThrow(/trailing byte/i)
	})
	it('rejects a redundant length prefix on the single-byte chain ID', () => {
		const payload = bytes.subarray(2)
		expect(bytes[1]).toBe(0xc0 + payload.length)
		expect(payload[0]).toBe(1)
		const overlong = Uint8Array.of(FrameTransaction.TYPE, 0xc0 + payload.length + 1, 0x81, ...payload)
		expect(() => FrameTransaction.deserialize(overlong)).toThrow(/non.?canonical|not canonically encoded/i)
	})
})
