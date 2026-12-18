import {
	type LeanSphincsKeyPair,
	type LeanSphincsParams,
	type LeanSphincsPreset,
	N,
	PRESETS,
	PUBLIC_KEY_LENGTH,
	resolvePreset,
	SECRET_KEY_LENGTH,
	SEED_LENGTH,
	TAG_FORS_LEAF,
	TAG_FORS_PRF,
	TAG_FORS_ROOTS,
	TAG_TREE_NODE,
	TAG_WOTS_HASH,
	TAG_WOTS_PK,
	TAG_WOTS_PRF,
	W,
	WOTS_LEN,
	WOTS_LEN1,
	WOTS_LEN2,
} from './leanSphincsParams.js'
import { keccak256 } from './viem.js'

export {
	type LeanSphincsKeyPair,
	type LeanSphincsParams,
	type LeanSphincsPreset,
	N,
	PRESETS,
	PUBLIC_KEY_LENGTH,
	resolvePreset,
	SECRET_KEY_LENGTH,
	SEED_LENGTH,
	TAG_FORS_LEAF,
	TAG_FORS_PRF,
	TAG_FORS_ROOTS,
	TAG_TREE_NODE,
	TAG_WOTS_HASH,
	TAG_WOTS_PK,
	TAG_WOTS_PRF,
	W,
	WOTS_LEN,
	WOTS_LEN1,
	WOTS_LEN2,
}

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
