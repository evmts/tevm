import {
	ADRS_PREFIX_LEN,
	keccakBytes,
	N,
	type SphincsCtx,
	TAG_TREE_NODE,
	TAG_WOTS_HASH,
	TAG_WOTS_PK,
	TAG_WOTS_PRF,
	tweakHash2,
	tweakHashInto,
	W,
	WOTS_LEN,
	WOTS_LEN1,
	writeAdrs,
} from './leanSphincsCore.js'

export { createForsRootsBuf, forsTreeRootFromSigInto, forsTreeSignInto } from './leanSphincsFors.js'

function wotsDigestToBaseW(msg: Uint8Array): Uint8Array {
	const digits = new Uint8Array(WOTS_LEN)
	let csum = 0
	for (let i = 0; i < N; i++) {
		const byte = msg[i] as number
		const hi = byte >> 4
		const lo = byte & 0x0f
		digits[2 * i] = hi
		digits[2 * i + 1] = lo
		csum += 30 - hi - lo
	}
	digits[WOTS_LEN1] = (csum >> 8) & 0x0f
	digits[WOTS_LEN1 + 1] = (csum >> 4) & 0x0f
	digits[WOTS_LEN1 + 2] = csum & 0x0f
	return digits
}

/** Advance a WOTS+ chain in-place inside `ctx.buf1[ADRS_PREFIX_LEN..]` and copy result to `out[outOffset..]`. */
function wotsChainInPlace(
	ctx: SphincsCtx,
	layer: number,
	tree: bigint,
	kp: number,
	chain: number,
	startIdx: number,
	steps: number,
	out: Uint8Array,
	outOffset: number,
): void {
	if (steps > 0) {
		writeAdrs(ctx.buf1, ctx.view1, TAG_WOTS_HASH, layer, tree, kp, chain, startIdx)
		const hashIdxOff = ADRS_PREFIX_LEN - 4
		for (let i = 0; i < steps; i++) {
			ctx.view1.setUint32(hashIdxOff, startIdx + i, false)
			const digest = keccakBytes(ctx.buf1)
			ctx.buf1.set(digest.subarray(0, N), ADRS_PREFIX_LEN)
		}
	}
	out.set(ctx.buf1.subarray(ADRS_PREFIX_LEN, ADRS_PREFIX_LEN + N), outOffset)
}

/** Compute the WOTS+ public key for one XMSS leaf. */
export function wotsPkGen(ctx: SphincsCtx, skSeed: Uint8Array, layer: number, tree: bigint, kp: number): Uint8Array {
	writeAdrs(ctx.wotsPkBuf, ctx.wotsPkView, TAG_WOTS_PK, layer, tree, kp, 0, 0)
	for (let i = 0; i < WOTS_LEN; i++) {
		tweakHashInto(ctx, TAG_WOTS_PRF, layer, tree, kp, i, 0, skSeed, ctx.buf1, ADRS_PREFIX_LEN)
		wotsChainInPlace(ctx, layer, tree, kp, i, 0, W - 1, ctx.wotsPkBuf, ADRS_PREFIX_LEN + i * N)
	}
	return keccakBytes(ctx.wotsPkBuf).slice(0, N)
}

/**
 * Sign `msg` with WOTS+ into `sigOut[sigOffset..]` AND finish the remaining chain steps to return
 * the leaf's WOTS+ public key so `xmssRootAndAuth` avoids recomputing it from scratch.
 */
export function wotsSignAndPk(
	ctx: SphincsCtx,
	skSeed: Uint8Array,
	msg: Uint8Array,
	layer: number,
	tree: bigint,
	kp: number,
	sigOut: Uint8Array,
	sigOffset: number,
): Uint8Array {
	const digits = wotsDigestToBaseW(msg)
	writeAdrs(ctx.wotsPkBuf, ctx.wotsPkView, TAG_WOTS_PK, layer, tree, kp, 0, 0)
	for (let i = 0; i < WOTS_LEN; i++) {
		const d = digits[i] as number
		tweakHashInto(ctx, TAG_WOTS_PRF, layer, tree, kp, i, 0, skSeed, ctx.buf1, ADRS_PREFIX_LEN)
		wotsChainInPlace(ctx, layer, tree, kp, i, 0, d, sigOut, sigOffset + i * N)
		wotsChainInPlace(ctx, layer, tree, kp, i, d, W - 1 - d, ctx.wotsPkBuf, ADRS_PREFIX_LEN + i * N)
	}
	return keccakBytes(ctx.wotsPkBuf).slice(0, N)
}

/** Reconstruct a WOTS+ public key from a signature slice. */
export function wotsPkFromSig(
	ctx: SphincsCtx,
	msg: Uint8Array,
	sig: Uint8Array,
	sigOffset: number,
	layer: number,
	tree: bigint,
	kp: number,
): Uint8Array {
	const digits = wotsDigestToBaseW(msg)
	writeAdrs(ctx.wotsPkBuf, ctx.wotsPkView, TAG_WOTS_PK, layer, tree, kp, 0, 0)
	for (let i = 0; i < WOTS_LEN; i++) {
		const d = digits[i] as number
		ctx.buf1.set(sig.subarray(sigOffset + i * N, sigOffset + (i + 1) * N), ADRS_PREFIX_LEN)
		wotsChainInPlace(ctx, layer, tree, kp, i, d, W - 1 - d, ctx.wotsPkBuf, ADRS_PREFIX_LEN + i * N)
	}
	return keccakBytes(ctx.wotsPkBuf).slice(0, N)
}

/** Compute an XMSS Merkle root and optionally write the authentication path for `leafIdx`. */
export function xmssRootAndAuth(
	ctx: SphincsCtx,
	skSeed: Uint8Array,
	layer: number,
	tree: bigint,
	hp: number,
	leafIdx?: number,
	authOut?: Uint8Array,
	authOffset = 0,
	knownLeafPk?: Uint8Array,
): Uint8Array {
	const leaves = 1 << hp
	const nodes: Uint8Array[] = new Array(leaves)
	for (let i = 0; i < leaves; i++) {
		nodes[i] = i === leafIdx && knownLeafPk ? knownLeafPk : wotsPkGen(ctx, skSeed, layer, tree, i)
	}
	let levelSize = leaves
	let curIdx = leafIdx ?? 0
	for (let lvl = 0; lvl < hp; lvl++) {
		if (authOut !== undefined) authOut.set(nodes[curIdx ^ 1] as Uint8Array, authOffset + lvl * N)
		const nextSize = levelSize >> 1
		for (let j = 0; j < nextSize; j++) {
			nodes[j] = tweakHash2(
				ctx,
				TAG_TREE_NODE,
				layer,
				tree,
				0,
				lvl + 1,
				j,
				nodes[2 * j] as Uint8Array,
				nodes[2 * j + 1] as Uint8Array,
			)
		}
		levelSize = nextSize
		curIdx >>= 1
	}
	return nodes[0] as Uint8Array
}

/** Reconstruct an XMSS Merkle root from a leaf public key and its authentication path. */
export function xmssRootFromAuth(
	ctx: SphincsCtx,
	leaf: Uint8Array,
	leafIdx: number,
	auth: Uint8Array,
	authOffset: number,
	hp: number,
	layer: number,
	tree: bigint,
): Uint8Array {
	let node = leaf
	let idx = leafIdx
	for (let lvl = 0; lvl < hp; lvl++) {
		const sib = auth.subarray(authOffset + lvl * N, authOffset + (lvl + 1) * N)
		node =
			(idx & 1) === 0
				? tweakHash2(ctx, TAG_TREE_NODE, layer, tree, 0, lvl + 1, idx >> 1, node, sib)
				: tweakHash2(ctx, TAG_TREE_NODE, layer, tree, 0, lvl + 1, idx >> 1, sib, node)
		idx >>= 1
	}
	return node
}
