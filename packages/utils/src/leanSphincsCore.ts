import { keccak256 } from './viem.js'

/** Byte length of LeanSphincs hash outputs and seeds (`n = 16`). */
export const N = 16
/** Winternitz parameter (`w = 16`, 4-bit digits). */
export const W = 16
/** Number of message chains in WOTS+. */
export const WOTS_LEN1 = 32
/** Number of checksum chains in WOTS+. */
export const WOTS_LEN2 = 3
/** Total WOTS+ chains (`WOTS_LEN1 + WOTS_LEN2 = 35`). */
export const WOTS_LEN = 35
/** Byte length of the deterministic LeanSphincs keygen seed (`3 * N = 48`). */
export const SEED_LENGTH = 48
/** Byte length of a LeanSphincs public key (`pkSeed || pkRoot = 32`). */
export const PUBLIC_KEY_LENGTH = 32
/** Byte length of a LeanSphincs secret key (`skSeed || skPrf || pkSeed || pkRoot = 64`). */
export const SECRET_KEY_LENGTH = 64

/** Supported LeanSphincs parameter presets. */
export type LeanSphincsPreset = '128f' | '128s'

/** Concrete tree and signature geometry for a LeanSphincs preset. */
export interface LeanSphincsParams {
	readonly id: number
	readonly d: number
	readonly hp: number
	readonly h: number
	readonly forsK: number
	readonly forsA: number
	readonly sigBytes: number
}

/** Canonical LeanSphincs parameter sets (`128f` fast sign, `128s` small signature). */
export const PRESETS: Record<LeanSphincsPreset, LeanSphincsParams> = {
	'128f': {
		id: 0,
		d: 22,
		hp: 3,
		h: 66,
		forsK: 33,
		forsA: 6,
		sigBytes: N + 33 * (1 + 6) * N + 22 * (WOTS_LEN + 3) * N, // 17088
	},
	'128s': {
		id: 1,
		d: 16,
		hp: 4,
		h: 64,
		forsK: 22,
		forsA: 8,
		sigBytes: N + 22 * (1 + 8) * N + 16 * (WOTS_LEN + 4) * N, // 13168
	},
}

/** LeanSphincs public and secret key pair. */
export interface LeanSphincsKeyPair {
	readonly publicKey: Uint8Array
	readonly secretKey: Uint8Array
}

export const TAG_WOTS_HASH = 0x00
export const TAG_WOTS_PK = 0x01
export const TAG_TREE_NODE = 0x02
export const TAG_FORS_LEAF = 0x03
export const TAG_FORS_ROOTS = 0x04
export const TAG_WOTS_PRF = 0x05
export const TAG_FORS_PRF = 0x06

const DOMAIN_SEED = new TextEncoder().encode('LEANSPHINCS-V2-SEED')
const DOMAIN_V2 = new TextEncoder().encode('LEANSPHINCS-V2')
const DOMAIN_R2 = new TextEncoder().encode('LEANSPHINCS-R2')
const DOMAIN_M2 = new TextEncoder().encode('LEANSPHINCS-M2')
export const ADRS_PREFIX_LEN = DOMAIN_V2.length + N + 1 + 24

/** Reusable per-operation scratch buffers avoiding millions of per-hash allocations. */
export interface SphincsCtx {
	readonly domSeed: Uint8Array
	readonly buf1: Uint8Array
	readonly view1: DataView
	readonly buf2: Uint8Array
	readonly view2: DataView
	readonly wotsPkBuf: Uint8Array
	readonly wotsPkView: DataView
}

/** Compute raw 32-byte Keccak-256 digest. */
export function keccakBytes(data: Uint8Array): Uint8Array {
	return keccak256(data, 'bytes')
}

/** Look up preset parameters safely without prototype leakage. */
export function resolvePreset(preset: LeanSphincsPreset): LeanSphincsParams {
	if (preset === '128f') return PRESETS['128f']
	if (preset === '128s') return PRESETS['128s']
	throw new RangeError(`Unknown LeanSphincs preset: ${String(preset)}`)
}

/** Write ADRS fields into `buf` / `view` at the standard LeanSphincs-V2 offsets. */
export function writeAdrs(
	buf: Uint8Array,
	view: DataView,
	tag: number,
	layer: number,
	tree: bigint | undefined,
	kp: number,
	chain: number,
	hashIdx: number,
): void {
	const off = DOMAIN_V2.length + N
	buf[off] = tag
	view.setUint32(off + 1, layer, false)
	view.setBigUint64(off + 5, tree ?? 0n, false)
	view.setUint32(off + 13, kp, false)
	view.setUint32(off + 17, chain, false)
	view.setUint32(off + 21, hashIdx, false)
}

/** Derive domain-separated `domSeed` and initialize reusable scratch buffers for one operation. */
export function createCtx(pkSeed: Uint8Array, presetId: number): SphincsCtx {
	const seedBuf = new Uint8Array(DOMAIN_SEED.length + 1 + N)
	seedBuf.set(DOMAIN_SEED, 0)
	seedBuf[DOMAIN_SEED.length] = presetId
	seedBuf.set(pkSeed, DOMAIN_SEED.length + 1)
	const domSeed = keccakBytes(seedBuf).subarray(0, N)

	const buf1 = new Uint8Array(ADRS_PREFIX_LEN + N)
	buf1.set(DOMAIN_V2, 0)
	buf1.set(domSeed, DOMAIN_V2.length)
	const buf2 = new Uint8Array(ADRS_PREFIX_LEN + 2 * N)
	buf2.set(DOMAIN_V2, 0)
	buf2.set(domSeed, DOMAIN_V2.length)
	const wotsPkBuf = new Uint8Array(ADRS_PREFIX_LEN + WOTS_LEN * N)
	wotsPkBuf.set(DOMAIN_V2, 0)
	wotsPkBuf.set(domSeed, DOMAIN_V2.length)

	return {
		domSeed,
		buf1,
		view1: new DataView(buf1.buffer, buf1.byteOffset, buf1.byteLength),
		buf2,
		view2: new DataView(buf2.buffer, buf2.byteOffset, buf2.byteLength),
		wotsPkBuf,
		wotsPkView: new DataView(wotsPkBuf.buffer, wotsPkBuf.byteOffset, wotsPkBuf.byteLength),
	}
}

/** Single-input tweakable hash writing the `N`-byte result directly into `out[outOffset..]`. */
export function tweakHashInto(
	ctx: SphincsCtx,
	tag: number,
	layer: number,
	tree: bigint,
	kp: number,
	chain: number,
	hashIdx: number,
	input: Uint8Array,
	out: Uint8Array,
	outOffset: number,
): void {
	writeAdrs(ctx.buf1, ctx.view1, tag, layer, tree, kp, chain, hashIdx)
	ctx.buf1.set(input, ADRS_PREFIX_LEN)
	const digest = keccakBytes(ctx.buf1)
	out.set(digest.subarray(0, N), outOffset)
}

/** Two-input tweakable hash returning a fresh `N`-byte node slice. */
export function tweakHash2(
	ctx: SphincsCtx,
	tag: number,
	layer: number,
	tree: bigint,
	kp: number,
	chain: number,
	hashIdx: number,
	left: Uint8Array,
	right: Uint8Array,
): Uint8Array {
	writeAdrs(ctx.buf2, ctx.view2, tag, layer, tree, kp, chain, hashIdx)
	ctx.buf2.set(left, ADRS_PREFIX_LEN)
	ctx.buf2.set(right, ADRS_PREFIX_LEN + N)
	return keccakBytes(ctx.buf2).slice(0, N)
}

/** Derive randomized message digest nonce `R`. */
export function prfMsg(skPrf: Uint8Array, optRand: Uint8Array, msg: Uint8Array, presetId: number): Uint8Array {
	const buf = new Uint8Array(DOMAIN_R2.length + 1 + 2 * N + msg.length)
	let off = 0
	buf.set(DOMAIN_R2, off)
	off += DOMAIN_R2.length
	buf[off++] = presetId
	buf.set(skPrf, off)
	off += N
	buf.set(optRand, off)
	off += N
	buf.set(msg, off)
	return keccakBytes(buf).slice(0, N)
}

/** Expand the randomized message digest using a single pre-allocated hash buffer. */
export function hMsgExpand(
	r: Uint8Array,
	pkSeed: Uint8Array,
	pkRoot: Uint8Array,
	msg: Uint8Array,
	presetId: number,
	outLen: number,
): Uint8Array {
	const out = new Uint8Array(outLen)
	const ctrOff = DOMAIN_M2.length + 1 + 3 * N
	const buf = new Uint8Array(ctrOff + 4 + msg.length)
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
	let off = 0
	buf.set(DOMAIN_M2, off)
	off += DOMAIN_M2.length
	buf[off++] = presetId
	buf.set(r, off)
	off += N
	buf.set(pkSeed, off)
	off += N
	buf.set(pkRoot, off)
	buf.set(msg, ctrOff + 4)

	let counter = 0
	let written = 0
	while (written < outLen) {
		view.setUint32(ctrOff, counter++, false)
		const block = keccakBytes(buf)
		const take = Math.min(32, outLen - written)
		out.set(block.subarray(0, take), written)
		written += take
	}
	return out
}

/** Extract `width` big-endian bits starting at `bitOffset` from `buf`. */
export function extractBits(buf: Uint8Array, bitOffset: number, width: number): bigint {
	let val = 0n
	for (let b = 0; b < width; b++) {
		const pos = bitOffset + b
		const byte = buf[pos >> 3] as number
		val = (val << 1n) | BigInt((byte >> (7 - (pos & 7))) & 1)
	}
	return val
}

/** Constant-time equality check over byte slices with explicit length check. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false
	let diff = 0
	for (let i = 0; i < a.length; i++) {
		diff |= (a[i] as number) ^ (b[i] as number)
	}
	return diff === 0
}
