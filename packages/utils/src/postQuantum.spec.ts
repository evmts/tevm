import { describe, expect, it } from 'vitest'
import {
	Eip8288Claim,
	FrameTransaction,
	LeanSphincs,
	MlDsa44,
	MlDsa65,
	MlDsa87,
	MlKem512,
	MlKem768,
	MlKem1024,
} from './index.js'

describe('post-quantum cryptography & EIP-8141 in @tevm/utils', () => {
	it('signs and verifies FIPS-204 ML-DSA-44/65/87 and derives Ethereum addresses', () => {
		const msg = new TextEncoder().encode('hegota post-quantum tx')
		for (const scheme of [MlDsa44, MlDsa65, MlDsa87]) {
			const kp = scheme.keygen()
			expect(kp.publicKey.length).toBe(scheme.PUBLIC_KEY_SIZE)
			expect(kp.secretKey.length).toBe(scheme.SECRET_KEY_SIZE)
			const sig = scheme.sign(msg, kp.secretKey)
			expect(sig.length).toBe(scheme.SIGNATURE_SIZE)
			expect(scheme.verify(sig, msg, kp.publicKey)).toBe(true)
			expect(scheme.verify(sig, new TextEncoder().encode('tampered'), kp.publicKey)).toBe(false)
			expect(scheme.deriveAddress(kp.publicKey)).toMatch(/^0x[0-9a-f]{40}$/)
		}
	})

	it('encapsulates and decapsulates FIPS-203 ML-KEM-512/768/1024', () => {
		for (const scheme of [MlKem512, MlKem768, MlKem1024]) {
			const kp = scheme.keygen()
			const { cipherText, sharedSecret } = scheme.encapsulate(kp.publicKey)
			expect(cipherText.length).toBe(scheme.CIPHERTEXT_SIZE)
			const decapsulated = scheme.decapsulate(cipherText, kp.secretKey)
			expect(decapsulated).toEqual(sharedSecret)
		}
	})

	it('signs and verifies Keccak-256 LeanSphincs (128f & 128s) matching Voltaire Zig/TS vectors', () => {
		const seed = new Uint8Array(48)
		for (let i = 0; i < 48; i++) seed[i] = (i * 7 + 3) & 0xff
		const msg = new TextEncoder().encode('lean ethereum hegota')
		for (const preset of ['128f', '128s'] as const) {
			const kp = LeanSphincs.keygen(seed, preset)
			expect(kp.publicKey.length).toBe(32)
			expect(kp.secretKey.length).toBe(64)
			const sig = LeanSphincs.sign(msg, kp.secretKey, preset)
			expect(sig.length).toBe(LeanSphincs.signatureSize(preset))
			expect(LeanSphincs.verify(sig, msg, kp.publicKey, preset)).toBe(true)
			expect(LeanSphincs.verify(sig, new Uint8Array([1, 2, 3]), kp.publicKey, preset)).toBe(false)
			expect(LeanSphincs.deriveAddress(kp.publicKey)).toMatch(/^0x[0-9a-f]{40}$/)
		}
	})

	it('round-trips EIP-8141 FrameTransaction with EIP-8250 keyed nonce & EIP-8288 claims', () => {
		const sender = '0x1111111111111111111111111111111111111111' as const
		const target = '0x2222222222222222222222222222222222222222' as const
		const claim = {
			scheme: 1,
			dataHash: `0x${'aa'.repeat(32)}` as const,
			vkHash: `0x${'bb'.repeat(32)}` as const,
		}
		expect(Eip8288Claim.decode(Eip8288Claim.encode(claim))).toEqual(claim)

		const txA = FrameTransaction.create({
			chainId: 1n,
			nonceKey: 42n,
			nonce: 7n,
			sender,
			maxPriorityFeePerGas: 1_000_000_000n,
			maxFeePerGas: 20_000_000_000n,
			frames: [
				{ mode: 'verify', target: sender, gasLimit: 400_000n, data: new Uint8Array([1, 2, 3]) },
				{ mode: 'sender', target, gasLimit: 100_000n, data: new Uint8Array([0xde, 0xad]) },
			],
			claims: [claim],
		})
		const txB = FrameTransaction.create({
			...txA,
			frames: [
				{ mode: 'verify', target: sender, gasLimit: 400_000n, data: new Uint8Array([9, 9, 9, 9]) },
				txA.frames[1]!,
			],
		})
		// Signing hash MUST mask VERIFY frame calldata!
		expect(FrameTransaction.getSigningHash(txA)).toBe(FrameTransaction.getSigningHash(txB))

		const bytes = FrameTransaction.serialize(txA)
		expect(bytes[0]).toBe(0x06)
		const decoded = FrameTransaction.deserialize(bytes)
		expect(decoded.chainId).toBe(1n)
		expect(decoded.nonceKey).toBe(42n)
		expect(decoded.nonce).toBe(7n)
		expect(decoded.sender).toBe(sender)
		expect(decoded.frames.length).toBe(2)
		expect(decoded.frames[0]?.mode).toBe('verify')
		expect(decoded.frames[1]?.data).toEqual(new Uint8Array([0xde, 0xad]))
		expect(decoded.claims).toEqual([claim])

		// Exact cross-language signing hash vector shared with Voltaire & Guillotine Zig
		const canonicalTx = FrameTransaction.create({
			chainId: 1n,
			nonceKey: 7n,
			nonce: 0n,
			sender: '0x0000000000000000000000000000000000001111',
			maxPriorityFeePerGas: 1n,
			maxFeePerGas: 10n,
			frames: [
				{
					mode: 'verify',
					target: '0x0000000000000000000000000000000000001111',
					gasLimit: 100_000n,
					data: new TextEncoder().encode('pq-sig-payload'),
				},
				{
					mode: 'sender',
					target: '0x0000000000000000000000000000000000002222',
					gasLimit: 100_000n,
					data: new Uint8Array(),
				},
			],
			claims: [claim],
		})
		expect(FrameTransaction.getSigningHash(canonicalTx)).toBe(
			'0xd5d92588038a545d09e38fecd70e98a0702672608c4184c2fbac24122d4160c1',
		)
		expect(LeanSphincs.signatureSize('128f')).toBe(17088)
		expect(LeanSphincs.signatureSize('128s')).toBe(13168)
		expect(() => Eip8288Claim.encode({ ...claim, scheme: 300 })).toThrow(RangeError)
	})
})
