import { describe, expect, it } from 'vitest'
import { constantTimeEqual, createCtx, PRESETS, resolvePreset, writeAdrs } from './leanSphincsCore.js'
import { LeanSphincs } from './postQuantum.js'

describe('LeanSphincs core and tree edge cases', () => {
	it('constantTimeEqual handles empty, equal, different-byte, and mismatched-length buffers', () => {
		expect(constantTimeEqual(new Uint8Array(0), new Uint8Array(0))).toBe(true)
		expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true)
		expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false)
		expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))).toBe(false)
		expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false)
	})

	it('resolvePreset resolves 128f and 128s and rejects prototype properties', () => {
		expect(resolvePreset('128f')).toBe(PRESETS['128f'])
		expect(resolvePreset('128s')).toBe(PRESETS['128s'])
		expect(() => resolvePreset('hasOwnProperty' as never)).toThrow(RangeError)
		expect(() => resolvePreset('valueOf' as never)).toThrow(RangeError)
		expect(() => resolvePreset('' as never)).toThrow(RangeError)
	})

	it('writeAdrs encodes big-endian tree (> 32-bit), layer, keypair, height, and index fields cleanly', () => {
		const ctx = createCtx(new Uint8Array(16).fill(0xaa), PRESETS['128f'].id)
		const tree = 0x0102030405060708n
		writeAdrs(ctx.buf1, ctx.view1, 0x03, 0x05, tree, 0x01020304, 0x07, 0x11223344)
		// ADRS starts at byte 30 ("LEANSPHINCS-V2" (14 bytes) + 16-byte domSeed)
		const off = 14 + 16
		expect(ctx.buf1[off]).toBe(0x03) // tag
		expect(ctx.view1.getUint32(off + 1, false)).toBe(0x05) // layer
		expect(ctx.view1.getBigUint64(off + 5, false)).toBe(tree)
		expect(ctx.view1.getUint32(off + 13, false)).toBe(0x01020304)
		expect(ctx.view1.getUint32(off + 17, false)).toBe(0x07) // chain / height
		expect(ctx.view1.getUint32(off + 21, false)).toBe(0x11223344)

		writeAdrs(ctx.buf1, ctx.view1, 0x01, 0, undefined, 0, 0, 0)
		expect(ctx.view1.getBigUint64(off + 5, false)).toBe(0n)
	})

	it('signs and verifies empty messages and rejects cross-key or cross-preset verification', () => {
		const seedA = new Uint8Array(48).fill(0x11)
		const seedB = new Uint8Array(48).fill(0x22)
		const kpA = LeanSphincs.keygen(seedA, '128f')
		const kpB = LeanSphincs.keygen(seedB, '128f')

		const emptyMsg = new Uint8Array(0)
		const sig = LeanSphincs.sign(emptyMsg, kpA.secretKey, '128f')
		expect(sig.length).toBe(LeanSphincs.signatureSize('128f'))
		expect(LeanSphincs.verify(sig, emptyMsg, kpA.publicKey, '128f')).toBe(true)
		expect(LeanSphincs.verify(sig, emptyMsg, kpB.publicKey, '128f')).toBe(false)
		expect(LeanSphincs.verify(sig, emptyMsg, kpA.publicKey, '128s')).toBe(false)
		expect(LeanSphincs.verify(sig, new Uint8Array([0]), kpA.publicKey, '128f')).toBe(false)
	}, 60_000)

	it('supports explicit optRand in randomized signing mode and verifies across distinct optRand values', () => {
		const seed = new Uint8Array(48)
		for (let i = 0; i < 48; i++) seed[i] = (i * 13 + 5) & 0xff
		const kp = LeanSphincs.keygen(seed, '128f')
		const msg = new TextEncoder().encode('randomized sphincs signature')
		const opt1 = new Uint8Array(16).fill(0x01)
		const opt2 = new Uint8Array(16).fill(0x02)

		const sig1 = LeanSphincs.sign(msg, kp.secretKey, '128f', opt1)
		const sig2 = LeanSphincs.sign(msg, kp.secretKey, '128f', opt2)
		expect(sig1).not.toEqual(sig2)
		expect(LeanSphincs.verify(sig1, msg, kp.publicKey, '128f')).toBe(true)
		expect(LeanSphincs.verify(sig2, msg, kp.publicKey, '128f')).toBe(true)
		expect(() => LeanSphincs.sign(msg, kp.secretKey, '128f', new Uint8Array(15))).toThrow(RangeError)
	}, 60_000)

	it('derives deterministic 20-byte Ethereum addresses from public keys and rejects wrong-size keys', () => {
		const seed = new Uint8Array(48).fill(0x5a)
		const kp = LeanSphincs.keygen(seed, '128f')
		const addr1 = LeanSphincs.deriveAddress(kp.publicKey)
		const addr2 = LeanSphincs.deriveAddress(kp.publicKey)
		expect(addr1).toBe(addr2)
		expect(addr1).toMatch(/^0x[0-9a-f]{40}$/)
		expect(() => LeanSphincs.deriveAddress(new Uint8Array(31))).toThrow(RangeError)
		expect(() => LeanSphincs.deriveAddress(new Uint8Array(33))).toThrow(RangeError)
	})
})
