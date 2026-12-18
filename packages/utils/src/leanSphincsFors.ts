import {
	ADRS_PREFIX_LEN,
	keccakBytes,
	N,
	type SphincsCtx,
	TAG_FORS_LEAF,
	TAG_FORS_PRF,
	TAG_FORS_ROOTS,
	tweakHash2,
	tweakHashInto,
	writeAdrs,
} from './leanSphincsCore.js'

/** Sign one FORS tree into `outSig[outOffset..]` and write its root into `forsBuf[rootOff..]`. */
export function forsTreeSignInto(
	ctx: SphincsCtx,
	skSeed: Uint8Array,
	tree: bigint,
	kp: number,
	treeIdx: number,
	forsA: number,
	leafIdx: number,
	outSig: Uint8Array,
	outOffset: number,
	forsBuf: Uint8Array,
	rootOff: number,
): void {
	const leaves = 1 << forsA
	const baseIdx = treeIdx * leaves
	const nodes: Uint8Array[] = new Array(leaves)
	for (let i = 0; i < leaves; i++) {
		tweakHashInto(ctx, TAG_FORS_PRF, 0, tree, kp, 0, baseIdx + i, skSeed, ctx.buf1, ADRS_PREFIX_LEN)
		if (i === leafIdx) outSig.set(ctx.buf1.subarray(ADRS_PREFIX_LEN, ADRS_PREFIX_LEN + N), outOffset)
		const leafNode = new Uint8Array(N)
		writeAdrs(ctx.buf1, ctx.view1, TAG_FORS_LEAF, 0, tree, kp, 0, baseIdx + i)
		leafNode.set(keccakBytes(ctx.buf1).subarray(0, N), 0)
		nodes[i] = leafNode
	}
	let levelSize = leaves
	let curIdx = leafIdx
	for (let lvl = 0; lvl < forsA; lvl++) {
		outSig.set(nodes[curIdx ^ 1] as Uint8Array, outOffset + (1 + lvl) * N)
		const nextSize = levelSize >> 1
		for (let j = 0; j < nextSize; j++) {
			nodes[j] = tweakHash2(
				ctx,
				TAG_FORS_LEAF,
				0,
				tree,
				kp,
				lvl + 1,
				(baseIdx >> (lvl + 1)) + j,
				nodes[2 * j] as Uint8Array,
				nodes[2 * j + 1] as Uint8Array,
			)
		}
		levelSize = nextSize
		curIdx >>= 1
	}
	forsBuf.set(nodes[0] as Uint8Array, rootOff)
}

/** Reconstruct one FORS tree root from a signature slice into `forsBuf[rootOff..]`. */
export function forsTreeRootFromSigInto(
	ctx: SphincsCtx,
	tree: bigint,
	kp: number,
	treeIdx: number,
	forsA: number,
	leafIdx: number,
	sig: Uint8Array,
	sigOffset: number,
	forsBuf: Uint8Array,
	rootOff: number,
): void {
	const baseIdx = treeIdx * (1 << forsA)
	let node: Uint8Array = new Uint8Array(N)
	tweakHashInto(ctx, TAG_FORS_LEAF, 0, tree, kp, 0, baseIdx + leafIdx, sig.subarray(sigOffset, sigOffset + N), node, 0)
	let idx = leafIdx
	for (let lvl = 0; lvl < forsA; lvl++) {
		const sib = sig.subarray(sigOffset + (1 + lvl) * N, sigOffset + (2 + lvl) * N)
		const hIdx = (baseIdx >> (lvl + 1)) + (idx >> 1)
		node =
			(idx & 1) === 0
				? tweakHash2(ctx, TAG_FORS_LEAF, 0, tree, kp, lvl + 1, hIdx, node, sib)
				: tweakHash2(ctx, TAG_FORS_LEAF, 0, tree, kp, lvl + 1, hIdx, sib, node)
		idx >>= 1
	}
	forsBuf.set(node, rootOff)
}

/** Allocate and initialize the FORS roots compression buffer with its ADRS prefix. */
export function createForsRootsBuf(ctx: SphincsCtx, tree: bigint, kp: number, forsK: number): Uint8Array {
	const buf = new Uint8Array(ADRS_PREFIX_LEN + forsK * N)
	buf.set(ctx.buf1.subarray(0, ADRS_PREFIX_LEN - 25), 0)
	writeAdrs(buf, new DataView(buf.buffer, buf.byteOffset, buf.byteLength), TAG_FORS_ROOTS, 0, tree, kp, 0, 0)
	return buf
}
