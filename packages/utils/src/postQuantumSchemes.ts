import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { ml_kem512, ml_kem768, ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import type { Address } from './abitype.js'
import { LeanSphincs as CanonicalLeanSphincs, type LeanSphincsPreset } from './leanSphincs.js'
import { resolvePreset } from './leanSphincsCore.js'
import { bytesToHex, keccak256 } from './viem.js'

const derivePqAddress = (publicKey: Uint8Array): Address =>
	bytesToHex(keccak256(publicKey, 'bytes').subarray(12, 32)) as Address

/** FIPS-204 ML-DSA public and secret keypair. */
export interface MlDsaKeypair {
	readonly publicKey: Uint8Array
	readonly secretKey: Uint8Array
}

/** FIPS-204 ML-DSA signing scheme interface. */
export interface MlDsaScheme {
	readonly PUBLIC_KEY_SIZE: number
	readonly SECRET_KEY_SIZE: number
	readonly SIGNATURE_SIZE: number
	readonly SEED_SIZE: number
	keygen(seed?: Uint8Array): MlDsaKeypair
	sign(message: Uint8Array, secretKey: Uint8Array, context?: Uint8Array): Uint8Array
	verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array, context?: Uint8Array): boolean
	deriveAddress(publicKey: Uint8Array): Address
}

function makeMlDsa(impl: typeof ml_dsa44, pkSize: number, skSize: number, sigSize: number): MlDsaScheme {
	return {
		PUBLIC_KEY_SIZE: pkSize,
		SECRET_KEY_SIZE: skSize,
		SIGNATURE_SIZE: sigSize,
		SEED_SIZE: 32,
		keygen(seed?: Uint8Array): MlDsaKeypair {
			if (seed !== undefined && seed.length !== 32) {
				throw new RangeError(`ML-DSA seed must be 32 bytes, got ${seed.length}`)
			}
			const kp = impl.keygen(seed)
			return { publicKey: kp.publicKey, secretKey: kp.secretKey }
		},
		sign(message: Uint8Array, secretKey: Uint8Array, context?: Uint8Array): Uint8Array {
			if (secretKey.length !== skSize) {
				throw new RangeError(`Expected ${skSize}-byte ML-DSA secret key, got ${secretKey.length}`)
			}
			if (context !== undefined && context.length > 255) {
				throw new RangeError(`ML-DSA context must be at most 255 bytes, got ${context.length}`)
			}
			return context ? impl.sign(message, secretKey, { context }) : impl.sign(message, secretKey)
		},
		verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array, context?: Uint8Array): boolean {
			if (signature.length !== sigSize || publicKey.length !== pkSize) return false
			if (context !== undefined && context.length > 255) return false
			return context
				? impl.verify(signature, message, publicKey, { context })
				: impl.verify(signature, message, publicKey)
		},
		deriveAddress(publicKey: Uint8Array): Address {
			if (publicKey.length !== pkSize) {
				throw new RangeError(`Expected ${pkSize}-byte ML-DSA public key, got ${publicKey.length}`)
			}
			return derivePqAddress(publicKey)
		},
	}
}

/** FIPS-204 ML-DSA-44 (NIST Security Level 2) signature scheme. */
export const MlDsa44: MlDsaScheme = makeMlDsa(ml_dsa44, 1312, 2560, 2420)
/** FIPS-204 ML-DSA-65 (NIST Security Level 3) signature scheme. */
export const MlDsa65: MlDsaScheme = makeMlDsa(ml_dsa65, 1952, 4032, 3309)
/** FIPS-204 ML-DSA-87 (NIST Security Level 5) signature scheme. */
export const MlDsa87: MlDsaScheme = makeMlDsa(ml_dsa87, 2592, 4896, 4627)
/** Namespace bundling all FIPS-204 ML-DSA parameter sets. */
export const MlDsa = { MlDsa44, MlDsa65, MlDsa87 } as const

/** FIPS-203 ML-KEM public and secret keypair. */
export interface MlKemKeypair {
	readonly publicKey: Uint8Array
	readonly secretKey: Uint8Array
}

/** Ciphertext and 32-byte shared secret produced by ML-KEM encapsulation. */
export interface MlKemEncapsulation {
	readonly cipherText: Uint8Array
	readonly sharedSecret: Uint8Array
}

/** FIPS-203 ML-KEM key encapsulation mechanism interface. */
export interface MlKemScheme {
	readonly PUBLIC_KEY_SIZE: number
	readonly SECRET_KEY_SIZE: number
	readonly CIPHERTEXT_SIZE: number
	readonly SHARED_SECRET_SIZE: number
	readonly SEED_SIZE: number
	readonly ENCAPS_SEED_SIZE: number
	keygen(seed?: Uint8Array): MlKemKeypair
	encapsulate(publicKey: Uint8Array, seed?: Uint8Array): MlKemEncapsulation
	decapsulate(cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array
}

function makeMlKem(impl: typeof ml_kem768, pkSize: number, skSize: number, ctSize: number): MlKemScheme {
	return {
		PUBLIC_KEY_SIZE: pkSize,
		SECRET_KEY_SIZE: skSize,
		CIPHERTEXT_SIZE: ctSize,
		SHARED_SECRET_SIZE: 32,
		SEED_SIZE: 64,
		ENCAPS_SEED_SIZE: 32,
		keygen(seed?: Uint8Array): MlKemKeypair {
			if (seed !== undefined && seed.length !== 64) {
				throw new RangeError(`ML-KEM keygen seed must be 64 bytes, got ${seed.length}`)
			}
			const kp = impl.keygen(seed)
			return { publicKey: kp.publicKey, secretKey: kp.secretKey }
		},
		encapsulate(publicKey: Uint8Array, seed?: Uint8Array): MlKemEncapsulation {
			if (publicKey.length !== pkSize) {
				throw new RangeError(`Expected ${pkSize}-byte ML-KEM public key, got ${publicKey.length}`)
			}
			if (seed !== undefined && seed.length !== 32) {
				throw new RangeError(`ML-KEM encapsulation seed must be 32 bytes, got ${seed.length}`)
			}
			const res = impl.encapsulate(publicKey, seed)
			return { cipherText: res.cipherText, sharedSecret: res.sharedSecret }
		},
		decapsulate(cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array {
			if (cipherText.length !== ctSize) {
				throw new RangeError(`Expected ${ctSize}-byte ML-KEM ciphertext, got ${cipherText.length}`)
			}
			if (secretKey.length !== skSize) {
				throw new RangeError(`Expected ${skSize}-byte ML-KEM secret key, got ${secretKey.length}`)
			}
			return impl.decapsulate(cipherText, secretKey)
		},
	}
}

/** FIPS-203 ML-KEM-512 (NIST Security Level 1) key encapsulation scheme. */
export const MlKem512: MlKemScheme = makeMlKem(ml_kem512, 800, 1632, 768)
/** FIPS-203 ML-KEM-768 (NIST Security Level 3) key encapsulation scheme. */
export const MlKem768: MlKemScheme = makeMlKem(ml_kem768, 1184, 2400, 1088)
/** FIPS-203 ML-KEM-1024 (NIST Security Level 5) key encapsulation scheme. */
export const MlKem1024: MlKemScheme = makeMlKem(ml_kem1024, 1568, 3168, 1568)
/** Namespace bundling all FIPS-203 ML-KEM parameter sets. */
export const MlKem = { MlKem512, MlKem768, MlKem1024 } as const

export type { LeanSphincsPreset }

/** Canonical Keccak-256 LeanSphincs wrapper with standardized size constants and validated `signatureSize`. */
export const LeanSphincs = {
	...CanonicalLeanSphincs,
	PUBLIC_KEY_SIZE: CanonicalLeanSphincs.PUBLIC_KEY_LENGTH,
	SECRET_KEY_SIZE: CanonicalLeanSphincs.SECRET_KEY_LENGTH,
	SEED_SIZE: CanonicalLeanSphincs.SEED_LENGTH,
	signatureSize(preset: LeanSphincsPreset = '128f'): number {
		return resolvePreset(preset).sigBytes
	},
} as const
