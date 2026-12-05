import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { ml_kem512, ml_kem768, ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import type { Address, Hex } from './abitype.js'
import { LeanSphincs as CanonicalLeanSphincs, type LeanSphincsPreset } from './leanSphincs.js'
import { bytesToHex, fromRlp, hexToBytes, keccak256, toRlp } from './viem.js'

// ── Helpers ──────────────────────────────────────────────────────────────────

function keccakBytes(data: Uint8Array): Uint8Array {
	return keccak256(data, 'bytes')
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
	let total = 0
	for (const p of parts) total += p.length
	const out = new Uint8Array(total)
	let off = 0
	for (const p of parts) {
		out.set(p, off)
		off += p.length
	}
	return out
}

function bigintToMinimalBytes(v: bigint): Uint8Array {
	if (v < 0n) throw new RangeError('Negative bigint cannot be RLP-encoded')
	if (v === 0n) return new Uint8Array(0)
	let hex = v.toString(16)
	if (hex.length % 2 === 1) hex = `0${hex}`
	return hexToBytes(`0x${hex}`)
}

function minimalBytesToBigint(b: Uint8Array): bigint {
	if (b.length === 0) return 0n
	if (b[0] === 0) throw new RangeError('Non-canonical RLP integer: leading zero byte')
	return BigInt(bytesToHex(b))
}

const MAX_U64 = (1n << 64n) - 1n
const MAX_U256 = (1n << 256n) - 1n

function assertUnsignedRange(name: string, v: bigint, max: bigint): void {
	if (v < 0n || v > max) throw new RangeError(`${name} out of range: ${v}`)
}

function validateAddressHex(addr: string): Uint8Array {
	if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
		throw new RangeError(`Invalid 20-byte Ethereum address: ${addr}`)
	}
	return hexToBytes(addr as Address)
}

function derivePqAddress(publicKey: Uint8Array): Address {
	const digest = keccakBytes(publicKey)
	return bytesToHex(digest.subarray(12, 32)) as Address
}

// ── FIPS-204 ML-DSA ──────────────────────────────────────────────────────────

export interface MlDsaKeypair {
	readonly publicKey: Uint8Array
	readonly secretKey: Uint8Array
}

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
			return context ? impl.sign(message, secretKey, { context }) : impl.sign(message, secretKey)
		},
		verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array, context?: Uint8Array): boolean {
			if (signature.length !== sigSize || publicKey.length !== pkSize) return false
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

export const MlDsa44: MlDsaScheme = makeMlDsa(ml_dsa44, 1312, 2560, 2420)
export const MlDsa65: MlDsaScheme = makeMlDsa(ml_dsa65, 1952, 4032, 3309)
export const MlDsa87: MlDsaScheme = makeMlDsa(ml_dsa87, 2592, 4896, 4627)
export const MlDsa = { MlDsa44, MlDsa65, MlDsa87 } as const

// ── FIPS-203 ML-KEM ──────────────────────────────────────────────────────────

export interface MlKemKeypair {
	readonly publicKey: Uint8Array
	readonly secretKey: Uint8Array
}

export interface MlKemEncapsulation {
	readonly cipherText: Uint8Array
	readonly sharedSecret: Uint8Array
}

export interface MlKemScheme {
	readonly PUBLIC_KEY_SIZE: number
	readonly SECRET_KEY_SIZE: number
	readonly CIPHERTEXT_SIZE: number
	readonly SHARED_SECRET_SIZE: number
	readonly SEED_SIZE: number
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
		keygen(seed?: Uint8Array): MlKemKeypair {
			if (seed !== undefined && seed.length !== 64) {
				throw new RangeError(`ML-KEM seed must be 64 bytes, got ${seed.length}`)
			}
			const kp = impl.keygen(seed)
			return { publicKey: kp.publicKey, secretKey: kp.secretKey }
		},
		encapsulate(publicKey: Uint8Array, seed?: Uint8Array): MlKemEncapsulation {
			if (publicKey.length !== pkSize) {
				throw new RangeError(`Expected ${pkSize}-byte ML-KEM public key, got ${publicKey.length}`)
			}
			const res = impl.encapsulate(publicKey, seed)
			return { cipherText: res.cipherText, sharedSecret: res.sharedSecret }
		},
		decapsulate(cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array {
			if (cipherText.length !== ctSize || secretKey.length !== skSize) {
				throw new RangeError('Invalid ML-KEM ciphertext or secret key length')
			}
			return impl.decapsulate(cipherText, secretKey)
		},
	}
}

export const MlKem512: MlKemScheme = makeMlKem(ml_kem512, 800, 1632, 768)
export const MlKem768: MlKemScheme = makeMlKem(ml_kem768, 1184, 2400, 1088)
export const MlKem1024: MlKemScheme = makeMlKem(ml_kem1024, 1568, 3168, 1568)
export const MlKem = { MlKem512, MlKem768, MlKem1024 } as const

// ── Keccak-256 LeanSphincs (byte-identical to Voltaire & Guillotine) ─────────

export type { LeanSphincsPreset }

export const LeanSphincs = {
	...CanonicalLeanSphincs,
	PUBLIC_KEY_SIZE: CanonicalLeanSphincs.PUBLIC_KEY_LENGTH,
	SECRET_KEY_SIZE: CanonicalLeanSphincs.SECRET_KEY_LENGTH,
	SEED_SIZE: CanonicalLeanSphincs.SEED_LENGTH,
	signatureSize(preset: LeanSphincsPreset = '128f'): number {
		return CanonicalLeanSphincs.PRESETS[preset].sigBytes
	},
} as const

// ── EIP-8141 FrameTransaction & EIP-8288 Claim ───────────────────────────────

export type FrameMode = 'default' | 'verify' | 'sender'

export interface FrameCall {
	readonly mode: FrameMode
	readonly target: Address
	readonly gasLimit: bigint
	readonly data: Uint8Array
}

export interface Eip8288ClaimData {
	readonly scheme: number
	readonly dataHash: Hex
	readonly vkHash: Hex
}

export interface FrameTransactionInput {
	readonly chainId: bigint
	readonly nonceKey?: bigint
	readonly nonce: bigint
	readonly sender: Address
	readonly maxPriorityFeePerGas: bigint
	readonly maxFeePerGas: bigint
	readonly frames: readonly FrameCall[]
	readonly claims?: readonly Eip8288ClaimData[]
}

export interface FrameTransactionData {
	readonly type: 0x06
	readonly chainId: bigint
	readonly nonceKey: bigint
	readonly nonce: bigint
	readonly sender: Address
	readonly maxPriorityFeePerGas: bigint
	readonly maxFeePerGas: bigint
	readonly frames: readonly FrameCall[]
	readonly claims: readonly Eip8288ClaimData[]
}

const FRAME_TX_TYPE = 0x06 as const

function modeToCode(mode: FrameMode): number {
	if (mode === 'default') return 0
	if (mode === 'verify') return 1
	if (mode === 'sender') return 2
	throw new RangeError(`Invalid EIP-8141 frame mode: ${String(mode)}`)
}

function codeToMode(code: number): FrameMode {
	if (code === 0) return 'default'
	if (code === 1) return 'verify'
	if (code === 2) return 'sender'
	throw new RangeError(`Invalid EIP-8141 frame mode: ${code}`)
}

export const Eip8288Claim = {
	encode(claim: Eip8288ClaimData): Uint8Array {
		if (!Number.isInteger(claim.scheme) || claim.scheme < 0 || claim.scheme > 255) {
			throw new RangeError(`Invalid EIP-8288 scheme id: ${claim.scheme}`)
		}
		const dataHash = hexToBytes(claim.dataHash)
		const vkHash = hexToBytes(claim.vkHash)
		if (dataHash.length !== 32 || vkHash.length !== 32) {
			throw new RangeError('EIP-8288 dataHash and vkHash must be 32 bytes')
		}
		return concatBytes(new Uint8Array([claim.scheme]), dataHash, vkHash)
	},
	decode(bytes: Uint8Array): Eip8288ClaimData {
		if (bytes.length !== 65) {
			throw new RangeError(`Expected 65-byte EIP-8288 claim, got ${bytes.length}`)
		}
		return {
			scheme: bytes[0] as number,
			dataHash: bytesToHex(bytes.subarray(1, 33)),
			vkHash: bytesToHex(bytes.subarray(33, 65)),
		}
	},
} as const

export const FrameTransaction = {
	TYPE: FRAME_TX_TYPE,
	encodeKeyedNonce(nonceKey: bigint, sequence: bigint): bigint {
		if (nonceKey < 0n || nonceKey >= 1n << 192n) throw new RangeError('nonceKey out of u192 range')
		if (sequence < 0n || sequence >= 1n << 64n) throw new RangeError('sequence out of u64 range')
		return (nonceKey << 64n) | sequence
	},
	decodeKeyedNonce(nonce: bigint): { nonceKey: bigint; sequence: bigint } {
		if (nonce < 0n || nonce >= 1n << 256n) throw new RangeError('keyedNonce out of u256 range')
		return { nonceKey: nonce >> 64n, sequence: nonce & ((1n << 64n) - 1n) }
	},
	create(input: FrameTransactionInput): FrameTransactionData {
		assertUnsignedRange('chainId', input.chainId, MAX_U64)
		assertUnsignedRange('maxPriorityFeePerGas', input.maxPriorityFeePerGas, MAX_U256)
		assertUnsignedRange('maxFeePerGas', input.maxFeePerGas, MAX_U256)
		validateAddressHex(input.sender)
		if (input.frames.length === 0 || input.frames.length > 64) {
			throw new RangeError(`EIP-8141 frame count must be between 1 and 64, got ${input.frames.length}`)
		}
		const nonceKey = input.nonceKey ?? 0n
		FrameTransaction.encodeKeyedNonce(nonceKey, input.nonce)
		const frames: FrameCall[] = input.frames.map((f) => {
			modeToCode(f.mode)
			validateAddressHex(f.target)
			assertUnsignedRange('gasLimit', f.gasLimit, MAX_U64)
			return {
				mode: f.mode,
				target: f.target.toLowerCase() as Address,
				gasLimit: f.gasLimit,
				data: new Uint8Array(f.data),
			}
		})
		const claims = (input.claims ?? []).map((c) => {
			Eip8288Claim.encode(c)
			return { scheme: c.scheme, dataHash: c.dataHash, vkHash: c.vkHash }
		})
		return {
			type: FRAME_TX_TYPE,
			chainId: input.chainId,
			nonceKey,
			nonce: input.nonce,
			sender: input.sender.toLowerCase() as Address,
			maxPriorityFeePerGas: input.maxPriorityFeePerGas,
			maxFeePerGas: input.maxFeePerGas,
			frames,
			claims,
		}
	},
	serialize(tx: FrameTransactionData, maskVerifyData = false): Uint8Array {
		const keyedNonce = FrameTransaction.encodeKeyedNonce(tx.nonceKey, tx.nonce)
		const rlpPayload = toRlp(
			[
				bigintToMinimalBytes(tx.chainId),
				bigintToMinimalBytes(keyedNonce),
				validateAddressHex(tx.sender),
				bigintToMinimalBytes(tx.maxPriorityFeePerGas),
				bigintToMinimalBytes(tx.maxFeePerGas),
				tx.frames.map((f) => [
					bigintToMinimalBytes(BigInt(modeToCode(f.mode))),
					validateAddressHex(f.target),
					bigintToMinimalBytes(f.gasLimit),
					maskVerifyData && f.mode === 'verify' ? new Uint8Array(0) : f.data,
				]),
				tx.claims.map((c) => Eip8288Claim.encode(c)),
			],
			'bytes',
		)
		return concatBytes(new Uint8Array([FRAME_TX_TYPE]), rlpPayload)
	},
	deserialize(bytes: Uint8Array): FrameTransactionData {
		if (bytes.length < 2 || bytes[0] !== FRAME_TX_TYPE) {
			throw new RangeError('Expected EIP-8141 Type 0x06 prefix')
		}
		const decoded = fromRlp(bytes.subarray(1), 'bytes')
		if (!Array.isArray(decoded) || decoded.length !== 7) {
			throw new RangeError('Invalid EIP-8141 RLP structure')
		}
		const [chainB, nonceB, senderB, prioB, maxFeeB, framesRaw, claimsRaw] = decoded
		if (
			!(chainB instanceof Uint8Array) ||
			!(nonceB instanceof Uint8Array) ||
			!(senderB instanceof Uint8Array) ||
			!(prioB instanceof Uint8Array) ||
			!(maxFeeB instanceof Uint8Array) ||
			!Array.isArray(framesRaw) ||
			!Array.isArray(claimsRaw)
		) {
			throw new RangeError('Invalid EIP-8141 RLP field types')
		}
		if (senderB.length !== 20) throw new RangeError('Invalid sender length in EIP-8141 transaction')
		const { nonceKey, sequence } = FrameTransaction.decodeKeyedNonce(minimalBytesToBigint(nonceB))
		const frames: FrameCall[] = framesRaw.map((entry) => {
			if (!Array.isArray(entry) || entry.length !== 4) {
				throw new RangeError('Invalid EIP-8141 frame tuple')
			}
			const [m, t, g, d] = entry
			if (
				!(m instanceof Uint8Array) ||
				!(t instanceof Uint8Array) ||
				!(g instanceof Uint8Array) ||
				!(d instanceof Uint8Array)
			) {
				throw new RangeError('Invalid EIP-8141 frame tuple field types')
			}
			if (t.length !== 20) throw new RangeError('Invalid frame target length in EIP-8141 transaction')
			return {
				mode: codeToMode(Number(minimalBytesToBigint(m))),
				target: bytesToHex(t) as Address,
				gasLimit: minimalBytesToBigint(g),
				data: d,
			}
		})
		const claims: Eip8288ClaimData[] = claimsRaw.map((entry) => {
			if (!(entry instanceof Uint8Array)) throw new RangeError('Invalid EIP-8288 claim entry')
			return Eip8288Claim.decode(entry)
		})
		return FrameTransaction.create({
			chainId: minimalBytesToBigint(chainB),
			nonceKey,
			nonce: sequence,
			sender: bytesToHex(senderB) as Address,
			maxPriorityFeePerGas: minimalBytesToBigint(prioB),
			maxFeePerGas: minimalBytesToBigint(maxFeeB),
			frames,
			claims,
		})
	},
	getSigningHash(tx: FrameTransactionData): Hex {
		return keccak256(FrameTransaction.serialize(tx, true))
	},
} as const
