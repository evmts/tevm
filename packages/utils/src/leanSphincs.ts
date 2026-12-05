import { hexToBytes, keccak256 } from './viem.js'

function keccak_256(data: Uint8Array): Uint8Array {
	return hexToBytes(keccak256(data))
}

/**
 * LeanSphincs — Keccak-256 Stateless Hash-Based Signatures (WOTS+ / XMSS / FORS)
 *
 * Byte-for-byte identical to `packages/voltaire-zig/src/crypto/lean_sphincs.zig`.
 */

export const N = 16;
export const W = 16;
export const WOTS_LEN1 = 32;
export const WOTS_LEN2 = 3;
export const WOTS_LEN = 35;
export const SEED_LENGTH = 48;
export const PUBLIC_KEY_LENGTH = 32;
export const SECRET_KEY_LENGTH = 64;

export type LeanSphincsPreset = "128f" | "128s";

export interface LeanSphincsParams {
	readonly id: number;
	readonly d: number;
	readonly hp: number;
	readonly h: number;
	readonly forsK: number;
	readonly forsA: number;
	readonly sigBytes: number;
}

export const PRESETS: Record<LeanSphincsPreset, LeanSphincsParams> = {
	"128f": {
		id: 0,
		d: 22,
		hp: 3,
		h: 66,
		forsK: 33,
		forsA: 6,
		sigBytes: N + 33 * (1 + 6) * N + 22 * (WOTS_LEN + 3) * N, // 17088
	},
	"128s": {
		id: 1,
		d: 16,
		hp: 4,
		h: 64,
		forsK: 22,
		forsA: 8,
		sigBytes: N + 22 * (1 + 8) * N + 16 * (WOTS_LEN + 4) * N, // 13168
	},
};

export interface LeanSphincsKeyPair {
	readonly publicKey: Uint8Array;
	readonly secretKey: Uint8Array;
}

const DOMAIN_SEED = new TextEncoder().encode("LEANSPHINCS-V2-SEED");
const DOMAIN_V2 = new TextEncoder().encode("LEANSPHINCS-V2");
const DOMAIN_R2 = new TextEncoder().encode("LEANSPHINCS-R2");
const DOMAIN_M2 = new TextEncoder().encode("LEANSPHINCS-M2");

const TAG_WOTS_HASH = 0x00;
const TAG_WOTS_PK = 0x01;
const TAG_TREE_NODE = 0x02;
const TAG_FORS_LEAF = 0x03;
const TAG_FORS_ROOTS = 0x04;
const TAG_WOTS_PRF = 0x05;
const TAG_FORS_PRF = 0x06;

interface Adrs {
	tag: number;
	layer?: number;
	tree?: bigint;
	kp?: number;
	chain?: number;
	hashIdx?: number;
}

function deriveDomainSeed(pkSeed: Uint8Array, presetId: number): Uint8Array {
	return keccak_256(
		concatBytes([DOMAIN_SEED, new Uint8Array([presetId]), pkSeed]),
	).slice(0, N);
}

function encodeAdrsPrefix(pkSeed: Uint8Array, adrs: Adrs): Uint8Array {
	const buf = new Uint8Array(DOMAIN_V2.length + N + 1 + 24);
	let off = 0;
	buf.set(DOMAIN_V2, off);
	off += DOMAIN_V2.length;
	buf.set(pkSeed, off);
	off += N;
	buf[off++] = adrs.tag;
	const view = new DataView(buf.buffer, buf.byteOffset + off, 24);
	view.setUint32(0, adrs.layer ?? 0, false);
	view.setBigUint64(4, adrs.tree ?? 0n, false);
	view.setUint32(12, adrs.kp ?? 0, false);
	view.setUint32(16, adrs.chain ?? 0, false);
	view.setUint32(20, adrs.hashIdx ?? 0, false);
	return buf;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
	let total = 0;
	for (const p of parts) total += p.length;
	const out = new Uint8Array(total);
	let off = 0;
	for (const p of parts) {
		out.set(p, off);
		off += p.length;
	}
	return out;
}

function tweakHash(
	pkSeed: Uint8Array,
	adrs: Adrs,
	input: Uint8Array,
): Uint8Array {
	const prefix = encodeAdrsPrefix(pkSeed, adrs);
	return keccak_256(concatBytes([prefix, input])).slice(0, N);
}

function tweakHash2(
	pkSeed: Uint8Array,
	adrs: Adrs,
	left: Uint8Array,
	right: Uint8Array,
): Uint8Array {
	const prefix = encodeAdrsPrefix(pkSeed, adrs);
	return keccak_256(concatBytes([prefix, left, right])).slice(0, N);
}

function prfKey(
	skSeed: Uint8Array,
	pkSeed: Uint8Array,
	adrs: Adrs,
): Uint8Array {
	return tweakHash(pkSeed, adrs, skSeed);
}

function prfMsg(
	skPrf: Uint8Array,
	optRand: Uint8Array,
	msg: Uint8Array,
	presetId: number,
): Uint8Array {
	return keccak_256(
		concatBytes([DOMAIN_R2, new Uint8Array([presetId]), skPrf, optRand, msg]),
	).slice(0, N);
}

function hMsgExpand(
	r: Uint8Array,
	pkSeed: Uint8Array,
	pkRoot: Uint8Array,
	msg: Uint8Array,
	presetId: number,
	outLen: number,
): Uint8Array {
	const out = new Uint8Array(outLen);
	const ctrBuf = new Uint8Array(4);
	const ctrView = new DataView(ctrBuf.buffer);
	const pidBuf = new Uint8Array([presetId]);
	let counter = 0;
	let offset = 0;
	while (offset < outLen) {
		ctrView.setUint32(0, counter++, false);
		const block = keccak_256(
			concatBytes([DOMAIN_M2, pidBuf, r, pkSeed, pkRoot, ctrBuf, msg]),
		);
		const take = Math.min(32, outLen - offset);
		out.set(block.subarray(0, take), offset);
		offset += take;
	}
	return out;
}

function wotsChain(
	pkSeed: Uint8Array,
	startVal: Uint8Array,
	startIdx: number,
	steps: number,
	adrs: Adrs,
): Uint8Array {
	let cur = startVal;
	for (let i = 0; i < steps; i++) {
		cur = tweakHash(
			pkSeed,
			{ ...adrs, tag: TAG_WOTS_HASH, hashIdx: startIdx + i },
			cur,
		);
	}
	return cur;
}

function wotsDigestToBaseW(msg: Uint8Array): Uint8Array {
	const digits = new Uint8Array(WOTS_LEN);
	let csum = 0;
	for (let i = 0; i < N; i++) {
		const byte = msg[i] ?? 0;
		const hi = byte >> 4;
		const lo = byte & 0x0f;
		digits[2 * i] = hi;
		digits[2 * i + 1] = lo;
		csum += 15 - hi + (15 - lo);
	}
	digits[WOTS_LEN1] = (csum >> 8) & 0x0f;
	digits[WOTS_LEN1 + 1] = (csum >> 4) & 0x0f;
	digits[WOTS_LEN1 + 2] = csum & 0x0f;
	return digits;
}

function wotsPkGen(
	skSeed: Uint8Array,
	pkSeed: Uint8Array,
	layer: number,
	tree: bigint,
	kp: number,
): Uint8Array {
	const parts: Uint8Array[] = [
		encodeAdrsPrefix(pkSeed, { tag: TAG_WOTS_PK, layer, tree, kp }),
	];
	for (let i = 0; i < WOTS_LEN; i++) {
		const skI = prfKey(skSeed, pkSeed, {
			tag: TAG_WOTS_PRF,
			layer,
			tree,
			kp,
			chain: i,
		});
		const pkI = wotsChain(pkSeed, skI, 0, W - 1, {
			tag: TAG_WOTS_HASH,
			layer,
			tree,
			kp,
			chain: i,
		});
		parts.push(pkI);
	}
	return keccak_256(concatBytes(parts)).slice(0, N);
}

function wotsSign(
	skSeed: Uint8Array,
	pkSeed: Uint8Array,
	msg: Uint8Array,
	layer: number,
	tree: bigint,
	kp: number,
	sigOut: Uint8Array,
	sigOffset: number,
): void {
	const digits = wotsDigestToBaseW(msg);
	for (let i = 0; i < WOTS_LEN; i++) {
		const skI = prfKey(skSeed, pkSeed, {
			tag: TAG_WOTS_PRF,
			layer,
			tree,
			kp,
			chain: i,
		});
		const sigI = wotsChain(pkSeed, skI, 0, digits[i] ?? 0, {
			tag: TAG_WOTS_HASH,
			layer,
			tree,
			kp,
			chain: i,
		});
		sigOut.set(sigI, sigOffset + i * N);
	}
}

function wotsPkFromSig(
	pkSeed: Uint8Array,
	msg: Uint8Array,
	sig: Uint8Array,
	sigOffset: number,
	layer: number,
	tree: bigint,
	kp: number,
): Uint8Array {
	const digits = wotsDigestToBaseW(msg);
	const parts: Uint8Array[] = [
		encodeAdrsPrefix(pkSeed, { tag: TAG_WOTS_PK, layer, tree, kp }),
	];
	for (let i = 0; i < WOTS_LEN; i++) {
		const d = digits[i] ?? 0;
		const sigI = sig.subarray(sigOffset + i * N, sigOffset + (i + 1) * N);
		const pkI = wotsChain(pkSeed, sigI, d, W - 1 - d, {
			tag: TAG_WOTS_HASH,
			layer,
			tree,
			kp,
			chain: i,
		});
		parts.push(pkI);
	}
	return keccak_256(concatBytes(parts)).slice(0, N);
}

function xmssRootAndAuth(
	skSeed: Uint8Array,
	pkSeed: Uint8Array,
	layer: number,
	tree: bigint,
	hp: number,
	leafIdx?: number,
	authOut?: Uint8Array,
	authOffset = 0,
): Uint8Array {
	const leaves = 1 << hp;
	const nodes: Uint8Array[] = new Array(leaves);
	for (let i = 0; i < leaves; i++) {
		nodes[i] = wotsPkGen(skSeed, pkSeed, layer, tree, i);
	}
	let levelSize = leaves;
	let curIdx = leafIdx ?? 0;
	for (let lvl = 0; lvl < hp; lvl++) {
		if (authOut !== undefined) {
			const sibling = nodes[curIdx ^ 1];
			if (sibling) authOut.set(sibling, authOffset + lvl * N);
		}
		const nextSize = levelSize >> 1;
		for (let j = 0; j < nextSize; j++) {
			const left = nodes[2 * j];
			const right = nodes[2 * j + 1];
			if (!left || !right) throw new Error("XMSS node out of bounds");
			nodes[j] = tweakHash2(
				pkSeed,
				{
					tag: TAG_TREE_NODE,
					layer,
					tree,
					chain: lvl + 1,
					hashIdx: j,
				},
				left,
				right,
			);
		}
		levelSize = nextSize;
		curIdx >>= 1;
	}
	const root = nodes[0];
	if (!root) throw new Error("XMSS empty tree");
	return root;
}

function xmssRootFromAuth(
	pkSeed: Uint8Array,
	leaf: Uint8Array,
	leafIdx: number,
	auth: Uint8Array,
	authOffset: number,
	hp: number,
	layer: number,
	tree: bigint,
): Uint8Array {
	let node = leaf;
	let idx = leafIdx;
	for (let lvl = 0; lvl < hp; lvl++) {
		const sib = auth.subarray(authOffset + lvl * N, authOffset + (lvl + 1) * N);
		const adrs: Adrs = {
			tag: TAG_TREE_NODE,
			layer,
			tree,
			chain: lvl + 1,
			hashIdx: idx >> 1,
		};
		node =
			(idx & 1) === 0
				? tweakHash2(pkSeed, adrs, node, sib)
				: tweakHash2(pkSeed, adrs, sib, node);
		idx >>= 1;
	}
	return node;
}

function forsTreeSign(
	skSeed: Uint8Array,
	pkSeed: Uint8Array,
	tree: bigint,
	kp: number,
	treeIdx: number,
	forsA: number,
	leafIdx: number,
	outSig: Uint8Array,
	outOffset: number,
): Uint8Array {
	const leaves = 1 << forsA;
	const baseIdx = treeIdx * leaves;
	const nodes: Uint8Array[] = new Array(leaves);
	for (let i = 0; i < leaves; i++) {
		const sk = prfKey(skSeed, pkSeed, {
			tag: TAG_FORS_PRF,
			tree,
			kp,
			hashIdx: baseIdx + i,
		});
		if (i === leafIdx) {
			outSig.set(sk, outOffset);
		}
		nodes[i] = tweakHash(
			pkSeed,
			{ tag: TAG_FORS_LEAF, tree, kp, hashIdx: baseIdx + i },
			sk,
		);
	}
	let levelSize = leaves;
	let curIdx = leafIdx;
	for (let lvl = 0; lvl < forsA; lvl++) {
		const sibling = nodes[curIdx ^ 1];
		if (sibling) outSig.set(sibling, outOffset + (1 + lvl) * N);
		const nextSize = levelSize >> 1;
		for (let j = 0; j < nextSize; j++) {
			const left = nodes[2 * j];
			const right = nodes[2 * j + 1];
			if (!left || !right) throw new Error("FORS node out of bounds");
			nodes[j] = tweakHash2(
				pkSeed,
				{
					tag: TAG_FORS_LEAF,
					tree,
					kp,
					chain: lvl + 1,
					hashIdx: (baseIdx >> (lvl + 1)) + j,
				},
				left,
				right,
			);
		}
		levelSize = nextSize;
		curIdx >>= 1;
	}
	const root = nodes[0];
	if (!root) throw new Error("FORS empty tree");
	return root;
}

function forsTreeRootFromSig(
	pkSeed: Uint8Array,
	tree: bigint,
	kp: number,
	treeIdx: number,
	forsA: number,
	leafIdx: number,
	sig: Uint8Array,
	sigOffset: number,
): Uint8Array {
	const leaves = 1 << forsA;
	const baseIdx = treeIdx * leaves;
	let node = tweakHash(
		pkSeed,
		{ tag: TAG_FORS_LEAF, tree, kp, hashIdx: baseIdx + leafIdx },
		sig.subarray(sigOffset, sigOffset + N),
	);
	let idx = leafIdx;
	for (let lvl = 0; lvl < forsA; lvl++) {
		const sib = sig.subarray(
			sigOffset + (1 + lvl) * N,
			sigOffset + (2 + lvl) * N,
		);
		const adrs: Adrs = {
			tag: TAG_FORS_LEAF,
			tree,
			kp,
			chain: lvl + 1,
			hashIdx: (baseIdx >> (lvl + 1)) + (idx >> 1),
		};
		node =
			(idx & 1) === 0
				? tweakHash2(pkSeed, adrs, node, sib)
				: tweakHash2(pkSeed, adrs, sib, node);
		idx >>= 1;
	}
	return node;
}

function extractBits(
	buf: Uint8Array,
	bitOffset: number,
	width: number,
): bigint {
	let val = 0n;
	for (let b = 0; b < width; b++) {
		const pos = bitOffset + b;
		const byte = buf[pos >> 3] ?? 0;
		const bit = BigInt((byte >> (7 - (pos & 7))) & 1);
		val = (val << 1n) | bit;
	}
	return val;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	}
	return diff === 0;
}

function getPreset(preset: LeanSphincsPreset): LeanSphincsParams | undefined {
	if (preset === "128f") return PRESETS["128f"];
	if (preset === "128s") return PRESETS["128s"];
	return undefined;
}

function keygen(
	seed?: Uint8Array,
	preset: LeanSphincsPreset = "128f",
): LeanSphincsKeyPair {
	const actualSeed =
		seed ?? crypto.getRandomValues(new Uint8Array(SEED_LENGTH));
	if (actualSeed.length !== SEED_LENGTH) {
		throw new RangeError(
			`LeanSphincs seed must be ${SEED_LENGTH} bytes, got ${actualSeed.length}`,
		);
	}
	const p = getPreset(preset);
	if (!p) {
		throw new RangeError(`Unknown LeanSphincs preset: ${String(preset)}`);
	}
	const skSeed = actualSeed.subarray(0, N);
	const skPrf = actualSeed.subarray(N, 2 * N);
	const pkSeed = actualSeed.subarray(2 * N, 3 * N);
	const domSeed = deriveDomainSeed(pkSeed, p.id);

	const pkRoot = xmssRootAndAuth(skSeed, domSeed, p.d - 1, 0n, p.hp);

	const publicKey = new Uint8Array(PUBLIC_KEY_LENGTH);
	publicKey.set(pkSeed, 0);
	publicKey.set(pkRoot, N);

	const secretKey = new Uint8Array(SECRET_KEY_LENGTH);
	secretKey.set(skSeed, 0);
	secretKey.set(skPrf, N);
	secretKey.set(pkSeed, 2 * N);
	secretKey.set(pkRoot, 3 * N);

	return { publicKey, secretKey };
}

function sign(
	message: Uint8Array,
	secretKey: Uint8Array,
	preset: LeanSphincsPreset = "128f",
	optRand?: Uint8Array,
): Uint8Array {
	if (secretKey.length !== SECRET_KEY_LENGTH) {
		throw new RangeError(
			`LeanSphincs secretKey must be ${SECRET_KEY_LENGTH} bytes, got ${secretKey.length}`,
		);
	}
	if (optRand !== undefined && optRand.length !== N) {
		throw new RangeError(
			`LeanSphincs optRand must be ${N} bytes, got ${optRand.length}`,
		);
	}
	const p = getPreset(preset);
	if (!p) {
		throw new RangeError(`Unknown LeanSphincs preset: ${String(preset)}`);
	}
	const skSeed = secretKey.subarray(0, N);
	const skPrf = secretKey.subarray(N, 2 * N);
	const pkSeed = secretKey.subarray(2 * N, 3 * N);
	const pkRoot = secretKey.subarray(3 * N, 4 * N);
	const domSeed = deriveDomainSeed(pkSeed, p.id);

	const r = prfMsg(skPrf, optRand ?? pkSeed, message, p.id);
	const totalBits = p.forsK * p.forsA + p.h;
	const digest = hMsgExpand(
		r,
		pkSeed,
		pkRoot,
		message,
		p.id,
		Math.ceil(totalBits / 8),
	);

	const forsBits = p.forsK * p.forsA;
	const treeBits = p.h - p.hp;
	const treeAddr = extractBits(digest, forsBits, treeBits);
	const leafIdx = Number(extractBits(digest, forsBits + treeBits, p.hp));

	const sig = new Uint8Array(p.sigBytes);
	let pos = 0;
	sig.set(r, pos);
	pos += N;

	// 1. FORS
	const forsParts: Uint8Array[] = [
		encodeAdrsPrefix(domSeed, {
			tag: TAG_FORS_ROOTS,
			tree: treeAddr,
			kp: leafIdx,
		}),
	];
	const forsTreeSigLen = (1 + p.forsA) * N;
	for (let k = 0; k < p.forsK; k++) {
		const idx = Number(extractBits(digest, k * p.forsA, p.forsA));
		const rootK = forsTreeSign(
			skSeed,
			domSeed,
			treeAddr,
			leafIdx,
			k,
			p.forsA,
			idx,
			sig,
			pos,
		);
		forsParts.push(rootK);
		pos += forsTreeSigLen;
	}
	let curRoot: Uint8Array = keccak_256(concatBytes(forsParts)).slice(0, N);

	// 2. Hypertree XMSS
	let curTree = treeAddr;
	let curLeaf = leafIdx;
	const leafMask = (1n << BigInt(p.hp)) - 1n;
	for (let layer = 0; layer < p.d; layer++) {
		wotsSign(skSeed, domSeed, curRoot, layer, curTree, curLeaf, sig, pos);
		pos += WOTS_LEN * N;
		const authLen = p.hp * N;
		curRoot = xmssRootAndAuth(
			skSeed,
			domSeed,
			layer,
			curTree,
			p.hp,
			curLeaf,
			sig,
			pos,
		);
		pos += authLen;
		curLeaf = Number(curTree & leafMask);
		curTree >>= BigInt(p.hp);
	}

	return sig;
}

function verify(
	signature: Uint8Array,
	message: Uint8Array,
	publicKey: Uint8Array,
	preset: LeanSphincsPreset = "128f",
): boolean {
	const p = getPreset(preset);
	if (
		!p ||
		signature.length !== p.sigBytes ||
		publicKey.length !== PUBLIC_KEY_LENGTH
	) {
		return false;
	}
	const pkSeed = publicKey.subarray(0, N);
	const pkRoot = publicKey.subarray(N, 2 * N);
	const domSeed = deriveDomainSeed(pkSeed, p.id);

	let pos = 0;
	const r = signature.subarray(pos, pos + N);
	pos += N;

	const totalBits = p.forsK * p.forsA + p.h;
	const digest = hMsgExpand(
		r,
		pkSeed,
		pkRoot,
		message,
		p.id,
		Math.ceil(totalBits / 8),
	);

	const forsBits = p.forsK * p.forsA;
	const treeBits = p.h - p.hp;
	const treeAddr = extractBits(digest, forsBits, treeBits);
	const leafIdx = Number(extractBits(digest, forsBits + treeBits, p.hp));

	// 1. Reconstruct FORS root
	const forsParts: Uint8Array[] = [
		encodeAdrsPrefix(domSeed, {
			tag: TAG_FORS_ROOTS,
			tree: treeAddr,
			kp: leafIdx,
		}),
	];
	const forsTreeSigLen = (1 + p.forsA) * N;
	for (let k = 0; k < p.forsK; k++) {
		const idx = Number(extractBits(digest, k * p.forsA, p.forsA));
		const rootK = forsTreeRootFromSig(
			domSeed,
			treeAddr,
			leafIdx,
			k,
			p.forsA,
			idx,
			signature,
			pos,
		);
		forsParts.push(rootK);
		pos += forsTreeSigLen;
	}
	let curRoot: Uint8Array = keccak_256(concatBytes(forsParts)).slice(0, N);

	// 2. Walk hypertree
	let curTree = treeAddr;
	let curLeaf = leafIdx;
	const leafMask = (1n << BigInt(p.hp)) - 1n;
	for (let layer = 0; layer < p.d; layer++) {
		const wotsPk = wotsPkFromSig(
			domSeed,
			curRoot,
			signature,
			pos,
			layer,
			curTree,
			curLeaf,
		);
		pos += WOTS_LEN * N;
		const authLen = p.hp * N;
		curRoot = xmssRootFromAuth(
			domSeed,
			wotsPk,
			curLeaf,
			signature,
			pos,
			p.hp,
			layer,
			curTree,
		);
		pos += authLen;
		curLeaf = Number(curTree & leafMask);
		curTree >>= BigInt(p.hp);
	}

	return constantTimeEqual(curRoot, pkRoot);
}

function deriveAddress(publicKey: Uint8Array): `0x${string}` {
	if (publicKey.length !== PUBLIC_KEY_LENGTH) {
		throw new RangeError(
			`LeanSphincs publicKey must be ${PUBLIC_KEY_LENGTH} bytes, got ${publicKey.length}`,
		);
	}
	const digest = keccak_256(publicKey);
	let hex = "0x";
	for (let i = 12; i < 32; i++) {
		hex += (digest[i] ?? 0).toString(16).padStart(2, "0");
	}
	return hex as `0x${string}`;
}

export const LeanSphincs = {
	N,
	W,
	WOTS_LEN,
	SEED_LENGTH,
	PUBLIC_KEY_LENGTH,
	SECRET_KEY_LENGTH,
	PRESETS,
	keygen,
	sign,
	verify,
	deriveAddress,
} as const;
