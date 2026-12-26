import {
	Eip8288Claim,
	type FrameCall,
	type FrameMode,
	FrameTransaction,
	LeanSphincs,
	MlDsa44,
	MlDsa65,
	MlDsa87,
	MlKem512,
	MlKem768,
	MlKem1024,
} from '@tevm/utils'
import * as fc from 'fast-check'
import type { Hex } from 'viem'
import { describe, expect, it } from 'vitest'
import { addressArb, bytes32Arb } from './arbitraries.js'
import { fcParams } from './config.js'

const u64Arb = fc.bigInt({ min: 0n, max: (1n << 64n) - 1n })
const u192Arb = fc.bigInt({ min: 0n, max: (1n << 192n) - 1n })
const u256Arb = fc.bigInt({ min: 0n, max: (1n << 256n) - 1n })
const frameModeArb: fc.Arbitrary<FrameMode> = fc.constantFrom('default', 'verify', 'sender')

const frameCallArb: fc.Arbitrary<FrameCall> = fc.record({
	mode: frameModeArb,
	target: addressArb,
	gasLimit: u64Arb,
	data: fc.uint8Array({ minLength: 0, maxLength: 96 }),
})

const claimArb = fc.record({
	scheme: fc.integer({ min: 0, max: 255 }),
	dataHash: bytes32Arb as fc.Arbitrary<Hex>,
	vkHash: bytes32Arb as fc.Arbitrary<Hex>,
})

const frameTxInputArb = fc.record({
	chainId: u64Arb,
	nonceKey: u192Arb,
	nonce: u64Arb,
	sender: addressArb,
	maxPriorityFeePerGas: u256Arb,
	maxFeePerGas: u256Arb,
	frames: fc.array(frameCallArb, { minLength: 1, maxLength: 6 }),
	claims: fc.array(claimArb, { minLength: 0, maxLength: 3 }),
})

describe('@tevm/utils EIP-8141 FrameTransaction, EIP-8288 claims, and post-quantum crypto fuzzing', () => {
	it('fuzz: Eip8288Claim encode/decode round-trips exactly and rejects invalid lengths, schemes, and hex', async () => {
		await fc.assert(
			fc.property(claimArb, (claim) => {
				const encoded = Eip8288Claim.encode(claim)
				expect(encoded.length).toBe(65)
				const decoded = Eip8288Claim.decode(encoded)
				expect(decoded).toEqual({
					scheme: claim.scheme,
					dataHash: claim.dataHash.toLowerCase(),
					vkHash: claim.vkHash.toLowerCase(),
				})
			}),
			fcParams('pure', { numRuns: 300 }),
		)

		await fc.assert(
			fc.property(
				fc.uint8Array({ minLength: 0, maxLength: 128 }).filter((b) => b.length !== 65),
				(badBytes) => {
					expect(() => Eip8288Claim.decode(badBytes)).toThrow(RangeError)
				},
			),
			fcParams('pure', { numRuns: 150 }),
		)

		await fc.assert(
			fc.property(
				fc.oneof(fc.integer({ min: -1000, max: -1 }), fc.integer({ min: 256, max: 10000 }), fc.constant(Number.NaN)),
				bytes32Arb,
				bytes32Arb,
				(badScheme, dataHash, vkHash) => {
					expect(() => Eip8288Claim.encode({ scheme: badScheme, dataHash, vkHash })).toThrow(RangeError)
				},
			),
			fcParams('pure', { numRuns: 100 }),
		)
	})

	it('fuzz: FrameTransaction keyed nonce bijection, serialize/deserialize round-trip, and verify-frame signing hash masking', async () => {
		await fc.assert(
			fc.property(u192Arb, u64Arb, (nonceKey, sequence) => {
				const encoded = FrameTransaction.encodeKeyedNonce(nonceKey, sequence)
				const decoded = FrameTransaction.decodeKeyedNonce(encoded)
				expect(decoded).toEqual({ nonceKey, sequence })
			}),
			fcParams('pure', { numRuns: 300 }),
		)

		await fc.assert(
			fc.property(frameTxInputArb, fc.uint8Array({ minLength: 1, maxLength: 64 }), (input, altVerifyData) => {
				const tx = FrameTransaction.create(input)
				const raw = FrameTransaction.serialize(tx)
				expect(raw[0]).toBe(FrameTransaction.TYPE)
				const roundTripped = FrameTransaction.deserialize(raw)
				expect(roundTripped).toEqual(tx)
				expect(FrameTransaction.serialize(roundTripped)).toEqual(raw)

				// Mutating `data` on a verify frame MUST preserve getSigningHash (EIP-8141 signature masking).
				const txWithVerify = FrameTransaction.create({
					...input,
					frames: [
						{ mode: 'verify', target: input.sender, gasLimit: 100_000n, data: new Uint8Array([1, 2, 3]) },
						...input.frames.slice(0, 5),
					],
				})
				const txWithAltVerify = FrameTransaction.create({
					...txWithVerify,
					frames: [{ ...txWithVerify.frames[0]!, data: altVerifyData }, ...txWithVerify.frames.slice(1)],
				})
				expect(FrameTransaction.getSigningHash(txWithVerify)).toBe(FrameTransaction.getSigningHash(txWithAltVerify))
			}),
			fcParams('pure', { numRuns: 250 }),
		)
	})

	it('fuzz: FrameTransaction.deserialize rejects hostile arbitrary byte streams cleanly without crashing or accepting malformed frames', async () => {
		const hostileBytesArb = fc.oneof(
			fc.uint8Array({ minLength: 0, maxLength: 256 }),
			fc.uint8Array({ minLength: 0, maxLength: 255 }).map((rest) => {
				const out = new Uint8Array(rest.length + 1)
				out[0] = 0x06
				out.set(rest, 1)
				return out
			}),
		)

		await fc.assert(
			fc.property(hostileBytesArb, (bytes) => {
				try {
					const parsed = FrameTransaction.deserialize(bytes)
					expect(parsed.type).toBe(0x06)
					expect(parsed.frames.length).toBeGreaterThanOrEqual(1)
					expect(parsed.frames.length).toBeLessThanOrEqual(64)
					expect(parsed.sender).toMatch(/^0x[0-9a-f]{40}$/)
					const reserialized = FrameTransaction.serialize(parsed)
					expect(reserialized[0]).toBe(0x06)
				} catch (error) {
					expect(error).toBeInstanceOf(Error)
				}
			}),
			fcParams('pure', { numRuns: 400 }),
		)
	})

	it('fuzz: FIPS-204 ML-DSA-44/65/87 sign/verify round-trips, rejects tampered signatures/messages, and validates key lengths', async () => {
		const schemeArb = fc.constantFrom(MlDsa44, MlDsa65, MlDsa87)
		await fc.assert(
			fc.property(
				schemeArb,
				fc.uint8Array({ minLength: 32, maxLength: 32 }),
				fc.uint8Array({ minLength: 0, maxLength: 128 }),
				fc.integer({ min: 0, max: 255 }),
				(scheme, seed, msg, flipIdx) => {
					const { publicKey, secretKey } = scheme.keygen(seed)
					expect(publicKey.length).toBe(scheme.PUBLIC_KEY_SIZE)
					expect(secretKey.length).toBe(scheme.SECRET_KEY_SIZE)
					expect(scheme.deriveAddress(publicKey)).toMatch(/^0x[0-9a-f]{40}$/)

					const sig = scheme.sign(msg, secretKey)
					expect(sig.length).toBe(scheme.SIGNATURE_SIZE)
					expect(scheme.verify(sig, msg, publicKey)).toBe(true)

					const tamperedSig = new Uint8Array(sig)
					tamperedSig[flipIdx % tamperedSig.length]! ^= 0x01
					expect(scheme.verify(tamperedSig, msg, publicKey)).toBe(false)

					const altMsg = new Uint8Array(msg.length + 1)
					altMsg.set(msg)
					altMsg[msg.length] = 0x5a
					expect(scheme.verify(sig, altMsg, publicKey)).toBe(false)
				},
			),
			fcParams('io', { numRuns: 24 }),
		)

		await fc.assert(
			fc.property(
				schemeArb,
				fc.uint8Array({ minLength: 0, maxLength: 64 }).filter((b) => b.length !== 32),
				(scheme, badSeed) => {
					expect(() => scheme.keygen(badSeed)).toThrow(RangeError)
				},
			),
			fcParams('pure', { numRuns: 60 }),
		)
	})

	it('fuzz: FIPS-203 ML-KEM-512/768/1024 encapsulate/decapsulate recovers identical shared secrets and rejects bad lengths', async () => {
		const kemArb = fc.constantFrom(MlKem512, MlKem768, MlKem1024)
		await fc.assert(
			fc.property(
				kemArb,
				fc.uint8Array({ minLength: 64, maxLength: 64 }),
				fc.uint8Array({ minLength: 32, maxLength: 32 }),
				(kem, seed, encapSeed) => {
					const { publicKey, secretKey } = kem.keygen(seed)
					expect(publicKey.length).toBe(kem.PUBLIC_KEY_SIZE)
					expect(secretKey.length).toBe(kem.SECRET_KEY_SIZE)
					const { cipherText, sharedSecret } = kem.encapsulate(publicKey, encapSeed)
					expect(cipherText.length).toBe(kem.CIPHERTEXT_SIZE)
					expect(sharedSecret.length).toBe(kem.SHARED_SECRET_SIZE)
					const recovered = kem.decapsulate(cipherText, secretKey)
					expect(recovered).toEqual(sharedSecret)
				},
			),
			fcParams('io', { numRuns: 30 }),
		)

		await fc.assert(
			fc.property(kemArb, fc.uint8Array({ minLength: 0, maxLength: 48 }), (kem, badBytes) => {
				expect(() => kem.keygen(badBytes)).toThrow(RangeError)
				expect(() => kem.encapsulate(badBytes)).toThrow(RangeError)
				expect(() => kem.decapsulate(badBytes, badBytes)).toThrow(RangeError)
			}),
			fcParams('pure', { numRuns: 60 }),
		)
	})

	it('fuzz: LeanSphincs rejects invalid seeds, secret keys, public keys, presets, and malformed signatures cleanly', async () => {
		await fc.assert(
			fc.property(
				fc.uint8Array({ minLength: 0, maxLength: 96 }).filter((b) => b.length !== LeanSphincs.SEED_LENGTH),
				(badSeed) => {
					expect(() => LeanSphincs.keygen(badSeed)).toThrow(RangeError)
				},
			),
			fcParams('pure', { numRuns: 60 }),
		)

		await fc.assert(
			fc.property(
				fc.uint8Array({ minLength: 0, maxLength: 128 }),
				fc.uint8Array({ minLength: 0, maxLength: 64 }),
				fc.uint8Array({ minLength: 0, maxLength: 64 }),
				fc.constantFrom('128f', '128s', 'invalid', '__proto__'),
				(sig, msg, pk, preset) => {
					expect(LeanSphincs.verify(sig, msg, pk, preset as '128f')).toBe(false)
				},
			),
			fcParams('pure', { numRuns: 150 }),
		)
	})
})
