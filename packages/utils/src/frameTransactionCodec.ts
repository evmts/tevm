import type { Address, Hex } from './abitype.js'
import { bytesToHex, hexToBytes } from './viem.js'

export const MAX_U64 = (1n << 64n) - 1n
export const MAX_U256 = (1n << 256n) - 1n
export const MAX_FRAMES = 64
export const FRAME_TX_TYPE = 0x06 as const

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/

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

/** Concatenate byte arrays into a single newly allocated `Uint8Array`. */
export function concatBytes(...parts: Uint8Array[]): Uint8Array {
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

/** Encode a non-negative `bigint` as minimal big-endian bytes (`0n` -> empty array). */
export function bigintToMinimalBytes(v: bigint): Uint8Array {
	if (v < 0n) throw new RangeError('Negative bigint cannot be RLP-encoded')
	if (v === 0n) return new Uint8Array(0)
	let hex = v.toString(16)
	if (hex.length % 2 === 1) hex = `0${hex}`
	return hexToBytes(`0x${hex}`)
}

/** Decode canonical minimal big-endian RLP integer bytes, rejecting leading zeros and overflow. */
export function minimalBytesToBigint(b: Uint8Array, maxBytes: number, fieldName: string): bigint {
	if (b.length > maxBytes) throw new RangeError(`${fieldName} exceeds ${maxBytes} bytes: got ${b.length}`)
	if (b.length === 0) return 0n
	if (b[0] === 0) throw new RangeError('Non-canonical RLP integer: leading zero byte')
	return BigInt(bytesToHex(b))
}

/** Assert `0 <= v <= max`. */
export function assertUnsignedRange(name: string, v: bigint, max: bigint): void {
	if (v < 0n || v > max) throw new RangeError(`${name} out of range: ${v}`)
}

/** Validate a 20-byte `0x`-prefixed Ethereum address and convert to bytes. */
export function validateAddressHex(addr: string): Uint8Array {
	if (!ADDRESS_RE.test(addr)) throw new RangeError(`Invalid 20-byte Ethereum address: ${addr}`)
	return hexToBytes(addr as Address)
}

/** Validate a 32-byte `0x`-prefixed hex string and convert to bytes. */
export function validateBytes32Hex(label: string, value: string): Uint8Array {
	if (!BYTES32_RE.test(value)) {
		throw new RangeError(`EIP-8288 ${label} must be a 0x-prefixed 32-byte hex string (64 hex chars)`)
	}
	return hexToBytes(value as Hex)
}

/** Convert an EIP-8141 frame execution mode name to its RLP integer code. */
export function modeToCode(mode: FrameMode): number {
	if (mode === 'default') return 0
	if (mode === 'verify') return 1
	if (mode === 'sender') return 2
	throw new RangeError(`Invalid EIP-8141 frame mode: ${String(mode)}`)
}

/** Convert an EIP-8141 frame mode integer code to its canonical mode name. */
export function codeToMode(code: number): FrameMode {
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
