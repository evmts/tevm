import type { Address, Hex } from './abitype.js'
import { bytesToHex, fromRlp, hexToBytes, keccak256, toRlp } from './viem.js'

const MAX_U64 = (1n << 64n) - 1n
const MAX_U256 = (1n << 256n) - 1n
const MAX_FRAMES = 64
const FRAME_TX_TYPE = 0x06 as const
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/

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

function minimalBytesToBigint(b: Uint8Array, maxBytes: number, fieldName: string): bigint {
	if (b.length > maxBytes) throw new RangeError(`${fieldName} exceeds ${maxBytes} bytes: got ${b.length}`)
	if (b.length === 0) return 0n
	if (b[0] === 0) throw new RangeError('Non-canonical RLP integer: leading zero byte')
	return BigInt(bytesToHex(b))
}

function assertUnsignedRange(name: string, v: bigint, max: bigint): void {
	if (v < 0n || v > max) throw new RangeError(`${name} out of range: ${v}`)
}

function validateAddressHex(addr: string): Uint8Array {
	if (!ADDRESS_RE.test(addr)) throw new RangeError(`Invalid 20-byte Ethereum address: ${addr}`)
	return hexToBytes(addr as Address)
}

function validateBytes32Hex(label: string, value: string): Uint8Array {
	if (!BYTES32_RE.test(value)) {
		throw new RangeError(`EIP-8288 ${label} must be a 0x-prefixed 32-byte hex string (64 hex chars)`)
	}
	return hexToBytes(value as Hex)
}

/** EIP-8141 frame execution mode. */
export type FrameMode = 'default' | 'verify' | 'sender'

/** Individual execution frame inside an EIP-8141 Type `0x06` transaction. */
export interface FrameCall {
	readonly mode: FrameMode
	readonly target: Address
	readonly gasLimit: bigint
	readonly data: Uint8Array
}

/** EIP-8288 cryptographic proof claim attached to an EIP-8141 transaction. */
export interface Eip8288ClaimData {
	readonly scheme: number
	readonly dataHash: Hex
	readonly vkHash: Hex
}

/** Input fields accepted by {@link FrameTransaction.create}. */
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

/** Canonical validated EIP-8141 Type `0x06` transaction structure. */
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

/** Encoder and decoder for 65-byte EIP-8288 proof claims (`scheme || dataHash || vkHash`). */
export const Eip8288Claim = {
	encode(claim: Eip8288ClaimData): Uint8Array {
		if (!Number.isInteger(claim.scheme) || claim.scheme < 0 || claim.scheme > 255) {
			throw new RangeError(`Invalid EIP-8288 scheme id: ${claim.scheme}`)
		}
		const dataHash = validateBytes32Hex('dataHash', claim.dataHash)
		const vkHash = validateBytes32Hex('vkHash', claim.vkHash)
		return concatBytes(new Uint8Array([claim.scheme]), dataHash, vkHash)
	},
	decode(bytes: Uint8Array): Eip8288ClaimData {
		if (bytes.length !== 65) throw new RangeError(`Expected 65-byte EIP-8288 claim, got ${bytes.length}`)
		return {
			scheme: bytes[0] as number,
			dataHash: bytesToHex(bytes.subarray(1, 33)),
			vkHash: bytesToHex(bytes.subarray(33, 65)),
		}
	},
} as const

/** Builder, RLP codec, keyed-nonce helper, and signing-hash calculator for EIP-8141 Type `0x06` transactions. */
export const FrameTransaction = {
	TYPE: FRAME_TX_TYPE,
	encodeKeyedNonce(nonceKey: bigint, sequence: bigint): bigint {
		if (nonceKey < 0n || nonceKey >= 1n << 192n) throw new RangeError('nonceKey out of u192 range')
		if (sequence < 0n || sequence >= 1n << 64n) throw new RangeError('sequence out of u64 range')
		return (nonceKey << 64n) | sequence
	},
	decodeKeyedNonce(nonce: bigint): { nonceKey: bigint; sequence: bigint } {
		if (nonce < 0n || nonce >= 1n << 256n) throw new RangeError('keyedNonce out of u256 range')
		return { nonceKey: nonce >> 64n, sequence: nonce & MAX_U64 }
	},
	create(input: FrameTransactionInput): FrameTransactionData {
		assertUnsignedRange('chainId', input.chainId, MAX_U64)
		assertUnsignedRange('maxPriorityFeePerGas', input.maxPriorityFeePerGas, MAX_U256)
		assertUnsignedRange('maxFeePerGas', input.maxFeePerGas, MAX_U256)
		validateAddressHex(input.sender)
		if (input.frames.length === 0 || input.frames.length > MAX_FRAMES) {
			throw new RangeError(`EIP-8141 frame count must be between 1 and ${MAX_FRAMES}, got ${input.frames.length}`)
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
			return { scheme: c.scheme, dataHash: c.dataHash.toLowerCase() as Hex, vkHash: c.vkHash.toLowerCase() as Hex }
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
		assertUnsignedRange('chainId', tx.chainId, MAX_U64)
		assertUnsignedRange('maxPriorityFeePerGas', tx.maxPriorityFeePerGas, MAX_U256)
		assertUnsignedRange('maxFeePerGas', tx.maxFeePerGas, MAX_U256)
		if (tx.frames.length === 0 || tx.frames.length > MAX_FRAMES) {
			throw new RangeError(`EIP-8141 frame count must be between 1 and ${MAX_FRAMES}, got ${tx.frames.length}`)
		}
		const keyedNonce = FrameTransaction.encodeKeyedNonce(tx.nonceKey, tx.nonce)
		const rlpPayload = toRlp(
			[
				bigintToMinimalBytes(tx.chainId),
				bigintToMinimalBytes(keyedNonce),
				validateAddressHex(tx.sender),
				bigintToMinimalBytes(tx.maxPriorityFeePerGas),
				bigintToMinimalBytes(tx.maxFeePerGas),
				tx.frames.map((f) => {
					assertUnsignedRange('gasLimit', f.gasLimit, MAX_U64)
					return [
						bigintToMinimalBytes(BigInt(modeToCode(f.mode))),
						validateAddressHex(f.target),
						bigintToMinimalBytes(f.gasLimit),
						maskVerifyData && f.mode === 'verify' ? new Uint8Array(0) : f.data,
					]
				}),
				tx.claims.map((c) => Eip8288Claim.encode(c)),
			],
			'bytes',
		)
		return concatBytes(new Uint8Array([FRAME_TX_TYPE]), rlpPayload)
	},
	deserialize(bytes: Uint8Array): FrameTransactionData {
		if (bytes.length < 2 || bytes[0] !== FRAME_TX_TYPE) throw new RangeError('Expected EIP-8141 Type 0x06 prefix')
		const decoded = fromRlp(bytes.subarray(1), 'bytes')
		if (!Array.isArray(decoded) || decoded.length !== 7) throw new RangeError('Invalid EIP-8141 RLP structure')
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
		if (framesRaw.length === 0 || framesRaw.length > MAX_FRAMES) {
			throw new RangeError(`EIP-8141 frame count must be between 1 and ${MAX_FRAMES}, got ${framesRaw.length}`)
		}
		if (senderB.length !== 20) throw new RangeError('Invalid sender length in EIP-8141 transaction')
		const chainId = minimalBytesToBigint(chainB, 8, 'chainId')
		const { nonceKey, sequence } = FrameTransaction.decodeKeyedNonce(minimalBytesToBigint(nonceB, 32, 'keyedNonce'))
		const maxPriorityFeePerGas = minimalBytesToBigint(prioB, 32, 'maxPriorityFeePerGas')
		const maxFeePerGas = minimalBytesToBigint(maxFeeB, 32, 'maxFeePerGas')
		const frames: FrameCall[] = framesRaw.map((entry) => {
			if (!Array.isArray(entry) || entry.length !== 4) throw new RangeError('Invalid EIP-8141 frame tuple')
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
				mode: codeToMode(Number(minimalBytesToBigint(m, 1, 'mode'))),
				target: bytesToHex(t) as Address,
				gasLimit: minimalBytesToBigint(g, 8, 'gasLimit'),
				data: new Uint8Array(d),
			}
		})
		const claims: Eip8288ClaimData[] = claimsRaw.map((entry) => {
			if (!(entry instanceof Uint8Array)) throw new RangeError('Invalid EIP-8288 claim entry')
			return Eip8288Claim.decode(entry)
		})
		return {
			type: FRAME_TX_TYPE,
			chainId,
			nonceKey,
			nonce: sequence,
			sender: bytesToHex(senderB) as Address,
			maxPriorityFeePerGas,
			maxFeePerGas,
			frames,
			claims,
		}
	},
	getSigningHash(tx: FrameTransactionData): Hex {
		return keccak256(FrameTransaction.serialize(tx, true))
	},
} as const
