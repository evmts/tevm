import { DefensiveNullCheckError } from '@tevm/errors'
import { describe, expect, it } from 'vitest'
import { bigintToMinimalBytes } from './frameTransactionCodec.js'
import {
	decodeHardhatConsoleLog,
	Eip8288Claim,
	FrameTransaction,
	invariant,
	LeanSphincs,
	MlDsa44,
	MlDsa65,
	MlDsa87,
	MlKem512,
	MlKem768,
	MlKem1024,
	PREFUNDED_ACCOUNTS,
	PREFUNDED_PRIVATE_KEYS,
	PREFUNDED_PUBLIC_KEYS,
	PREFUNDED_SEED,
	toRlp,
} from './index.js'

describe('@tevm/utils hardening contracts', () => {
	describe('invariant()', () => {
		it('accepts a string message and throws DefensiveNullCheckError with that message', () => {
			expect(() => invariant(false, 'explicit invariant reason')).toThrow(DefensiveNullCheckError)
			try {
				invariant(null, 'null value forbidden')
				expect.unreachable('should have thrown')
			} catch (err) {
				expect(err).toBeInstanceOf(DefensiveNullCheckError)
				expect((err as Error).message).toContain('null value forbidden')
			}
		})

		it('does not construct an Error on truthy conditions (lazy allocation)', () => {
			const originalPrepare = Error.prepareStackTrace
			let captures = 0
			Error.prepareStackTrace = (err, stack) => {
				captures++
				return originalPrepare ? originalPrepare(err, stack) : stack
			}
			try {
				for (let i = 0; i < 1_000; i++) {
					invariant(i >= 0)
					invariant(true, 'unused message')
				}
				expect(captures).toBe(0)
			} finally {
				Error.prepareStackTrace = originalPrepare
			}
		})
	})

	describe('prefunded accounts immutability', () => {
		it('exports frozen arrays and seed metadata', () => {
			expect(Object.isFrozen(PREFUNDED_PRIVATE_KEYS)).toBe(true)
			expect(Object.isFrozen(PREFUNDED_PUBLIC_KEYS)).toBe(true)
			expect(Object.isFrozen(PREFUNDED_ACCOUNTS)).toBe(true)
			expect(Object.isFrozen(PREFUNDED_SEED)).toBe(true)
			expect(PREFUNDED_PRIVATE_KEYS).toHaveLength(10)
			expect(PREFUNDED_PUBLIC_KEYS).toHaveLength(10)
			expect(PREFUNDED_ACCOUNTS).toHaveLength(10)
			for (let i = 0; i < 10; i++) {
				expect(PREFUNDED_ACCOUNTS[i]?.address).toBe(PREFUNDED_PUBLIC_KEYS[i])
			}
		})
	})

	describe('decodeHardhatConsoleLog() fast-path rejections', () => {
		it('rejects non-hex, short, odd-length, and unknown-selector payloads cleanly', () => {
			expect(decodeHardhatConsoleLog('0x')).toBeNull()
			expect(decodeHardhatConsoleLog('0x1234')).toBeNull()
			expect(decodeHardhatConsoleLog('0x1234567')).toBeNull()
			expect(decodeHardhatConsoleLog('0x12345678a')).toBeNull()
			expect(decodeHardhatConsoleLog('0xzzzzzzzz')).toBeNull()
			expect(decodeHardhatConsoleLog('0xdeadbeef')).toBeNull()
		})
	})

	describe('ML-KEM hardening', () => {
		it('exposes ENCAPS_SEED_SIZE = 32 and validates encapsulate seed length', () => {
			for (const scheme of [MlKem512, MlKem768, MlKem1024]) {
				expect(scheme.ENCAPS_SEED_SIZE).toBe(32)
				const kp = scheme.keygen()
				const seed = new Uint8Array(32).fill(0x42)
				const res1 = scheme.encapsulate(kp.publicKey, seed)
				const res2 = scheme.encapsulate(kp.publicKey, seed)
				expect(res1.cipherText).toEqual(res2.cipherText)
				expect(res1.sharedSecret).toEqual(res2.sharedSecret)
				expect(scheme.decapsulate(res1.cipherText, kp.secretKey)).toEqual(res1.sharedSecret)

				expect(() => scheme.encapsulate(kp.publicKey, new Uint8Array(31))).toThrow(RangeError)
				expect(() => scheme.encapsulate(kp.publicKey, new Uint8Array(33))).toThrow(RangeError)
				expect(() => scheme.encapsulate(new Uint8Array(10))).toThrow(RangeError)
			}
		})

		it('distinguishes invalid ciphertext length from invalid secret key length in decapsulate()', () => {
			const kp = MlKem768.keygen()
			const { cipherText } = MlKem768.encapsulate(kp.publicKey)
			expect(() => MlKem768.decapsulate(new Uint8Array(10), kp.secretKey)).toThrow(/ciphertext/i)
			expect(() => MlKem768.decapsulate(cipherText, new Uint8Array(10))).toThrow(/secret key/i)
		})

		it('validates keygen seed length (64 bytes)', () => {
			expect(() => MlKem512.keygen(new Uint8Array(32))).toThrow(RangeError)
			const seed = new Uint8Array(64).fill(7)
			expect(MlKem512.keygen(seed)).toEqual(MlKem512.keygen(seed))
		})
	})

	describe('ML-DSA hardening', () => {
		it('enforces FIPS-204 <= 255-byte context limit on sign and verify', () => {
			const msg = new TextEncoder().encode('tevm context bound test')
			const maxCtx = new Uint8Array(255).fill(1)
			const overCtx = new Uint8Array(256).fill(1)

			for (const scheme of [MlDsa44, MlDsa65, MlDsa87]) {
				const kp = scheme.keygen()
				const sig = scheme.sign(msg, kp.secretKey, maxCtx)
				expect(scheme.verify(sig, msg, kp.publicKey, maxCtx)).toBe(true)
				expect(scheme.verify(sig, msg, kp.publicKey, overCtx)).toBe(false)
				expect(() => scheme.sign(msg, kp.secretKey, overCtx)).toThrow(RangeError)
			}
		})

		it('returns false on malformed key/signature lengths in verify and throws on bad key/seed in sign/keygen', () => {
			const kp = MlDsa44.keygen()
			const msg = new Uint8Array([1, 2, 3])
			const sig = MlDsa44.sign(msg, kp.secretKey)
			expect(MlDsa44.verify(new Uint8Array(10), msg, kp.publicKey)).toBe(false)
			expect(MlDsa44.verify(sig, msg, new Uint8Array(10))).toBe(false)
			expect(() => MlDsa44.sign(msg, new Uint8Array(10))).toThrow(RangeError)
			expect(() => MlDsa44.keygen(new Uint8Array(16))).toThrow(RangeError)
			expect(() => MlDsa44.deriveAddress(new Uint8Array(10))).toThrow(RangeError)
		})
	})

	describe('LeanSphincs hardening', () => {
		it('rejects prototype keys and unknown presets in signatureSize/keygen/sign/verify', () => {
			expect(LeanSphincs.signatureSize('128f')).toBe(17088)
			expect(LeanSphincs.signatureSize('128s')).toBe(13168)
			expect(() => LeanSphincs.signatureSize('toString' as never)).toThrow(RangeError)
			expect(() => LeanSphincs.signatureSize('__proto__' as never)).toThrow(RangeError)
			expect(() => LeanSphincs.signatureSize('256f' as never)).toThrow(RangeError)
			expect(() => LeanSphincs.keygen(new Uint8Array(48), 'constructor' as never)).toThrow(RangeError)
		})

		it('validates key/seed sizes and returns false on mismatched signature or public key length', () => {
			expect(() => LeanSphincs.keygen(new Uint8Array(32), '128f')).toThrow(RangeError)
			expect(() => LeanSphincs.sign(new Uint8Array([1]), new Uint8Array(32), '128f')).toThrow(RangeError)
			expect(() => LeanSphincs.deriveAddress(new Uint8Array(16))).toThrow(RangeError)
			expect(LeanSphincs.verify(new Uint8Array(10), new Uint8Array([1]), new Uint8Array(32), '128f')).toBe(false)
			expect(LeanSphincs.verify(new Uint8Array(17088), new Uint8Array([1]), new Uint8Array(16), '128f')).toBe(false)
		})

		it('supports deterministic signing and rejects tampered signatures cleanly', () => {
			const seed = new Uint8Array(48)
			for (let i = 0; i < 48; i++) seed[i] = (i * 7 + 3) & 0xff
			const kp = LeanSphincs.keygen(seed, '128f')
			const msg = new TextEncoder().encode('deterministic sphincs vector')
			const sigA = LeanSphincs.sign(msg, kp.secretKey, '128f')
			const sigB = LeanSphincs.sign(msg, kp.secretKey, '128f')
			expect(sigA).toEqual(sigB)
			expect(LeanSphincs.verify(sigA, msg, kp.publicKey, '128f')).toBe(true)

			const tampered = new Uint8Array(sigA)
			tampered[0] = (tampered[0] ?? 0) ^ 0x01
			expect(LeanSphincs.verify(tampered, msg, kp.publicKey, '128f')).toBe(false)

			const tamperedTail = new Uint8Array(sigA)
			tamperedTail[tamperedTail.length - 1] = (tamperedTail[tamperedTail.length - 1] ?? 0) ^ 0x80
			expect(LeanSphincs.verify(tamperedTail, msg, kp.publicKey, '128f')).toBe(false)
		}, 60_000)
	})

	describe('Eip8288Claim and FrameTransaction hardening', () => {
		const sender = '0x1111111111111111111111111111111111111111' as const
		const validHash = `0x${'ab'.repeat(32)}` as const

		it('rejects malformed hashes and out-of-range scheme IDs in Eip8288Claim.encode()', () => {
			expect(() => Eip8288Claim.encode({ scheme: -1, dataHash: validHash, vkHash: validHash })).toThrow(RangeError)
			expect(() => Eip8288Claim.encode({ scheme: 256, dataHash: validHash, vkHash: validHash })).toThrow(RangeError)
			expect(() => Eip8288Claim.encode({ scheme: 1.5, dataHash: validHash, vkHash: validHash })).toThrow(RangeError)
			// 63 hex chars (odd nibble) must be rejected
			expect(() =>
				Eip8288Claim.encode({ scheme: 1, dataHash: `0x${'a'.repeat(63)}` as `0x${string}`, vkHash: validHash }),
			).toThrow(RangeError)
			// 64 chars with non-hex characters must be rejected
			expect(() =>
				Eip8288Claim.encode({ scheme: 1, dataHash: `0x${'gg'.repeat(32)}` as `0x${string}`, vkHash: validHash }),
			).toThrow(RangeError)
			// Decode wrong byte length must fail
			expect(() => Eip8288Claim.decode(new Uint8Array(64))).toThrow(RangeError)
			expect(() => Eip8288Claim.decode(new Uint8Array(66))).toThrow(RangeError)
		})

		it('enforces integer width and frame count bounds on serialize() and deserialize()', () => {
			const baseTx = FrameTransaction.create({
				chainId: 1n,
				nonceKey: 0n,
				nonce: 0n,
				sender,
				maxPriorityFeePerGas: 1n,
				maxFeePerGas: 2n,
				frames: [{ mode: 'default', target: sender, gasLimit: 21_000n, data: new Uint8Array() }],
			})

			// Direct serialize() validation on unvalidated objects
			expect(() => FrameTransaction.serialize({ ...baseTx, frames: [] })).toThrow(RangeError)
			expect(() => FrameTransaction.serialize({ ...baseTx, nonce: 1n << 64n })).toThrow(RangeError)
			expect(() => FrameTransaction.serialize({ ...baseTx, nonceKey: 1n << 192n })).toThrow(RangeError)
			expect(() => FrameTransaction.serialize({ ...baseTx, maxPriorityFeePerGas: 1n << 256n })).toThrow(RangeError)
			expect(() => FrameTransaction.serialize({ ...baseTx, maxFeePerGas: 1n << 256n })).toThrow(RangeError)
			expect(() => FrameTransaction.serialize({ ...baseTx, sender: '0x1234' as `0x${string}` })).toThrow(RangeError)
			expect(() =>
				FrameTransaction.serialize({
					...baseTx,
					frames: [{ mode: 'default', target: sender, gasLimit: 1n << 64n, data: new Uint8Array() }],
				}),
			).toThrow(RangeError)

			// > 64 frames rejected
			const tooManyFrames = Array.from({ length: 65 }, () => ({
				mode: 'default' as const,
				target: sender,
				gasLimit: 1n,
				data: new Uint8Array(),
			}))
			expect(() => FrameTransaction.create({ ...baseTx, frames: tooManyFrames })).toThrow(RangeError)

			// Deserialize rejects oversized field byte widths (e.g., 33-byte uint256, 9-byte gasLimit)
			const rlpWrap = (payload: unknown) => {
				const body = toRlp(payload as never, 'bytes')
				const out = new Uint8Array(1 + body.length)
				out[0] = 0x06
				out.set(body, 1)
				return out
			}
			const addr20 = new Uint8Array(20).fill(0x11)
			const empty = new Uint8Array(0)
			const bytes33 = new Uint8Array(33).fill(1)
			const bytes9 = new Uint8Array(9).fill(1)
			const validFrame = [empty, addr20, empty, empty]

			expect(() =>
				FrameTransaction.deserialize(rlpWrap([bytes33, empty, addr20, empty, empty, [validFrame], []])),
			).toThrow(RangeError)
			expect(() =>
				FrameTransaction.deserialize(rlpWrap([empty, bytes33, addr20, empty, empty, [validFrame], []])),
			).toThrow(RangeError)
			expect(() =>
				FrameTransaction.deserialize(rlpWrap([empty, empty, addr20, bytes33, empty, [validFrame], []])),
			).toThrow(RangeError)
			expect(() =>
				FrameTransaction.deserialize(rlpWrap([empty, empty, addr20, empty, bytes33, [validFrame], []])),
			).toThrow(RangeError)
			expect(() =>
				FrameTransaction.deserialize(
					rlpWrap([empty, empty, addr20, empty, empty, [[empty, addr20, bytes9, empty]], []]),
				),
			).toThrow(RangeError)
			expect(() => FrameTransaction.deserialize(rlpWrap([empty, empty, addr20, empty, empty, [], []]))).toThrow(
				RangeError,
			)
			expect(() =>
				FrameTransaction.deserialize(
					rlpWrap([empty, empty, new Uint8Array(19).fill(0x11), empty, empty, [validFrame], []]),
				),
			).toThrow(RangeError)
			expect(() => bigintToMinimalBytes(-1n)).toThrow(RangeError)
		})

		it('round-trips maximum EIP-8250 keyed nonceKey (uint192) and nonce (uint64) across serialize and deserialize', () => {
			const tx = FrameTransaction.create({
				chainId: 1n,
				nonceKey: (1n << 192n) - 1n,
				nonce: (1n << 64n) - 1n,
				sender,
				maxPriorityFeePerGas: 0n,
				maxFeePerGas: 0n,
				frames: [{ mode: 'verify', target: sender, gasLimit: 50_000n, data: new Uint8Array([0xaa, 0xbb]) }],
			})
			const serialized = FrameTransaction.serialize(tx)
			const decoded = FrameTransaction.deserialize(serialized)
			expect(decoded.frames[0]?.target).toBe(sender)
			expect(decoded.nonceKey).toBe((1n << 192n) - 1n)
			expect(decoded.nonce).toBe((1n << 64n) - 1n)
			expect(FrameTransaction.getSigningHash(decoded)).toBe(FrameTransaction.getSigningHash(tx))
		})
	})
})
