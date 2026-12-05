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
	toRlp,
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

	it('signs and verifies Keccak-256 LeanSphincs 128f matching Voltaire Zig/TS vectors', () => {
		const seed = new Uint8Array(48)
		for (let i = 0; i < 48; i++) seed[i] = i + 1
		const msg = new TextEncoder().encode('Hegota EIP-8141 post-quantum frame')
		const kp = LeanSphincs.keygen(seed, '128f')
		expect(kp.publicKey.length).toBe(32)
		expect(kp.secretKey.length).toBe(64)
		expect(LeanSphincs.deriveAddress(kp.publicKey)).toBe('0xc68dfdd3a279a0a57bae698d1841284ae1a7dfb1')
		const sig = LeanSphincs.sign(msg, kp.secretKey, '128f')
		expect(sig.length).toBe(17088)
		expect(LeanSphincs.verify(sig, msg, kp.publicKey, '128f')).toBe(true)
		expect(LeanSphincs.verify(sig, new Uint8Array([1, 2, 3]), kp.publicKey, '128f')).toBe(false)
	}, 60_000)

	it('signs and verifies Keccak-256 LeanSphincs 128s matching Voltaire Zig/TS vectors', () => {
		const seed = new Uint8Array(48)
		for (let i = 0; i < 48; i++) seed[i] = i + 1
		const msg = new TextEncoder().encode('Hegota EIP-8141 post-quantum frame')
		const kp = LeanSphincs.keygen(seed, '128s')
		expect(kp.publicKey.length).toBe(32)
		expect(kp.secretKey.length).toBe(64)
		expect(LeanSphincs.deriveAddress(kp.publicKey)).toBe('0x447db989868dc7f8a3a08741720e6146ef177e99')
		const sig = LeanSphincs.sign(msg, kp.secretKey, '128s')
		expect(sig.length).toBe(13168)
		expect(LeanSphincs.verify(sig, msg, kp.publicKey, '128s')).toBe(true)
		expect(LeanSphincs.verify(sig, new Uint8Array([1, 2, 3]), kp.publicKey, '128s')).toBe(false)
	}, 60_000)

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
		expect(LeanSphincs.signatureSize()).toBe(17088)
		expect(LeanSphincs.signatureSize('128f')).toBe(17088)
		expect(LeanSphincs.signatureSize('128s')).toBe(13168)
		expect(() => Eip8288Claim.encode({ ...claim, scheme: 300 })).toThrow(RangeError)
	})

	it('validates all ML-DSA, ML-KEM, LeanSphincs, Eip8288Claim, and FrameTransaction error branches', () => {
		const msg = new Uint8Array([1, 2, 3])
		const ctx = new TextEncoder().encode('tevm-pq-ctx')
		const sender = '0x1111111111111111111111111111111111111111' as const

		// ML-DSA validation + context path
		const dsaKp = MlDsa44.keygen(new Uint8Array(32).fill(7))
		const ctxSig = MlDsa44.sign(msg, dsaKp.secretKey, ctx)
		expect(MlDsa44.verify(ctxSig, msg, dsaKp.publicKey, ctx)).toBe(true)
		expect(MlDsa44.verify(new Uint8Array(1), msg, dsaKp.publicKey)).toBe(false)
		expect(MlDsa44.verify(ctxSig, msg, new Uint8Array(1))).toBe(false)
		expect(() => MlDsa44.keygen(new Uint8Array(1))).toThrow(RangeError)
		expect(() => MlDsa44.sign(msg, new Uint8Array(1))).toThrow(RangeError)
		expect(() => MlDsa44.deriveAddress(new Uint8Array(1))).toThrow(RangeError)

		// ML-KEM validation
		const kemKp = MlKem768.keygen(new Uint8Array(64).fill(9))
		expect(() => MlKem768.keygen(new Uint8Array(1))).toThrow(RangeError)
		expect(() => MlKem768.encapsulate(new Uint8Array(1))).toThrow(RangeError)
		expect(() => MlKem768.decapsulate(new Uint8Array(1), kemKp.secretKey)).toThrow(RangeError)
		expect(() => MlKem768.decapsulate(new Uint8Array(MlKem768.CIPHERTEXT_SIZE), new Uint8Array(1))).toThrow(RangeError)

		// LeanSphincs validation + random seed + optRand
		const rndKp = LeanSphincs.keygen()
		expect(rndKp.publicKey.length).toBe(32)
		expect(() => LeanSphincs.keygen(new Uint8Array(1))).toThrow(RangeError)
		expect(() => LeanSphincs.keygen(new Uint8Array(48), 'bad' as never)).toThrow(RangeError)
		expect(() => LeanSphincs.sign(msg, new Uint8Array(1))).toThrow(RangeError)
		expect(() => LeanSphincs.sign(msg, rndKp.secretKey, '128f', new Uint8Array(1))).toThrow(RangeError)
		expect(() => LeanSphincs.sign(msg, rndKp.secretKey, 'bad' as never)).toThrow(RangeError)
		expect(LeanSphincs.verify(new Uint8Array(1), msg, rndKp.publicKey, '128f')).toBe(false)
		expect(LeanSphincs.verify(new Uint8Array(17088), msg, new Uint8Array(1), '128f')).toBe(false)
		expect(LeanSphincs.verify(new Uint8Array(17088), msg, rndKp.publicKey, 'bad' as never)).toBe(false)
		expect(() => LeanSphincs.deriveAddress(new Uint8Array(1))).toThrow(RangeError)

		// Eip8288Claim validation
		expect(() => Eip8288Claim.encode({ scheme: 0, dataHash: '0x1234', vkHash: `0x${'bb'.repeat(32)}` })).toThrow(
			RangeError,
		)
		expect(() => Eip8288Claim.decode(new Uint8Array(10))).toThrow(RangeError)

		// FrameTransaction validation + default mode + zero integers
		expect(() => FrameTransaction.encodeKeyedNonce(-1n, 0n)).toThrow(RangeError)
		expect(() => FrameTransaction.encodeKeyedNonce(0n, 1n << 64n)).toThrow(RangeError)
		expect(() => FrameTransaction.decodeKeyedNonce(-1n)).toThrow(RangeError)
		expect(() =>
			FrameTransaction.create({
				chainId: -1n,
				nonce: 0n,
				sender,
				maxPriorityFeePerGas: 0n,
				maxFeePerGas: 0n,
				frames: [{ mode: 'default', target: sender, gasLimit: 0n, data: new Uint8Array() }],
			}),
		).toThrow(RangeError)
		expect(() =>
			FrameTransaction.create({
				chainId: 0n,
				nonce: 0n,
				sender: '0x1234',
				maxPriorityFeePerGas: 0n,
				maxFeePerGas: 0n,
				frames: [{ mode: 'default', target: sender, gasLimit: 0n, data: new Uint8Array() }],
			}),
		).toThrow(RangeError)
		expect(() =>
			FrameTransaction.create({
				chainId: 0n,
				nonce: 0n,
				sender,
				maxPriorityFeePerGas: 0n,
				maxFeePerGas: 0n,
				frames: [],
			}),
		).toThrow(RangeError)
		expect(() =>
			FrameTransaction.create({
				chainId: 0n,
				nonce: 0n,
				sender,
				maxPriorityFeePerGas: 0n,
				maxFeePerGas: 0n,
				frames: [{ mode: 'bogus' as never, target: sender, gasLimit: 0n, data: new Uint8Array() }],
			}),
		).toThrow(RangeError)

		// Default mode + zero values roundtrip
		const zeroTx = FrameTransaction.create({
			chainId: 0n,
			nonce: 0n,
			sender,
			maxPriorityFeePerGas: 0n,
			maxFeePerGas: 0n,
			frames: [{ mode: 'default', target: sender, gasLimit: 0n, data: new Uint8Array() }],
		})
		const zeroRoundtrip = FrameTransaction.deserialize(FrameTransaction.serialize(zeroTx))
		expect(zeroRoundtrip.frames[0]?.mode).toBe('default')
		expect(zeroRoundtrip.chainId).toBe(0n)

		// Negative bigint in serialize directly
		expect(() => FrameTransaction.serialize({ ...zeroTx, chainId: -1n })).toThrow(RangeError)

		// Malformed RLP deserialization cases
		const rlpWrap = (payload: unknown) => {
			const body = toRlp(payload as never, 'bytes')
			const out = new Uint8Array(1 + body.length)
			out[0] = 0x06
			out.set(body, 1)
			return out
		}
		const addr20 = new Uint8Array(20).fill(0x11)
		const empty = new Uint8Array(0)
		expect(() => FrameTransaction.deserialize(new Uint8Array([0x05, 0xc0]))).toThrow(RangeError)
		expect(() => FrameTransaction.deserialize(rlpWrap([empty]))).toThrow(RangeError)
		expect(() => FrameTransaction.deserialize(rlpWrap([[], empty, addr20, empty, empty, [], []]))).toThrow(RangeError)
		expect(() =>
			FrameTransaction.deserialize(rlpWrap([empty, empty, new Uint8Array(19), empty, empty, [], []])),
		).toThrow(RangeError)
		// Non-canonical RLP integer (0x00)
		expect(() =>
			FrameTransaction.deserialize(
				rlpWrap([new Uint8Array([0]), empty, addr20, empty, empty, [[empty, addr20, empty, empty]], []]),
			),
		).toThrow(RangeError)
		// Bad frame tuple length
		expect(() => FrameTransaction.deserialize(rlpWrap([empty, empty, addr20, empty, empty, [[empty]], []]))).toThrow(
			RangeError,
		)
		// Bad frame tuple field type
		expect(() =>
			FrameTransaction.deserialize(rlpWrap([empty, empty, addr20, empty, empty, [[[], addr20, empty, empty]], []])),
		).toThrow(RangeError)
		// Bad frame target length
		expect(() =>
			FrameTransaction.deserialize(
				rlpWrap([empty, empty, addr20, empty, empty, [[empty, new Uint8Array(10), empty, empty]], []]),
			),
		).toThrow(RangeError)
		// Bad frame mode code (3)
		expect(() =>
			FrameTransaction.deserialize(
				rlpWrap([empty, empty, addr20, empty, empty, [[new Uint8Array([3]), addr20, empty, empty]], []]),
			),
		).toThrow(RangeError)
		// Bad claim entry (array instead of bytes)
		expect(() =>
			FrameTransaction.deserialize(
				rlpWrap([empty, empty, addr20, empty, empty, [[empty, addr20, empty, empty]], [[]]]),
			),
		).toThrow(RangeError)
	})
})
