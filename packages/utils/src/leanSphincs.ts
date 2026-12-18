import {
	ADRS_PREFIX_LEN,
	constantTimeEqual,
	createCtx,
	extractBits,
	hMsgExpand,
	keccakBytes,
	type LeanSphincsKeyPair,
	type LeanSphincsParams,
	type LeanSphincsPreset,
	N,
	PRESETS,
	PUBLIC_KEY_LENGTH,
	prfMsg,
	resolvePreset,
	SECRET_KEY_LENGTH,
	SEED_LENGTH,
	W,
	WOTS_LEN,
	WOTS_LEN1,
	WOTS_LEN2,
} from './leanSphincsCore.js'
import {
	createForsRootsBuf,
	forsTreeRootFromSigInto,
	forsTreeSignInto,
	wotsPkFromSig,
	wotsSignAndPk,
	xmssRootAndAuth,
	xmssRootFromAuth,
} from './leanSphincsTrees.js'

export {
	type LeanSphincsKeyPair,
	type LeanSphincsParams,
	type LeanSphincsPreset,
	N,
	PRESETS,
	PUBLIC_KEY_LENGTH,
	SECRET_KEY_LENGTH,
	SEED_LENGTH,
	W,
	WOTS_LEN,
	WOTS_LEN1,
	WOTS_LEN2,
}

/** Generate a LeanSphincs keypair from an optional 48-byte deterministic seed. */
function keygen(seed?: Uint8Array, preset: LeanSphincsPreset = '128f'): LeanSphincsKeyPair {
	const actualSeed = seed ?? crypto.getRandomValues(new Uint8Array(SEED_LENGTH))
	if (actualSeed.length !== SEED_LENGTH) {
		throw new RangeError(`LeanSphincs seed must be ${SEED_LENGTH} bytes, got ${actualSeed.length}`)
	}
	const p = resolvePreset(preset)
	const skSeed = actualSeed.subarray(0, N)
	const skPrf = actualSeed.subarray(N, 2 * N)
	const pkSeed = actualSeed.subarray(2 * N, 3 * N)
	const ctx = createCtx(pkSeed, p.id)

	const pkRoot = xmssRootAndAuth(ctx, skSeed, p.d - 1, 0n, p.hp)

	const publicKey = new Uint8Array(PUBLIC_KEY_LENGTH)
	publicKey.set(pkSeed, 0)
	publicKey.set(pkRoot, N)

	const secretKey = new Uint8Array(SECRET_KEY_LENGTH)
	secretKey.set(skSeed, 0)
	secretKey.set(skPrf, N)
	secretKey.set(pkSeed, 2 * N)
	secretKey.set(pkRoot, 3 * N)

	return { publicKey, secretKey }
}

/** Sign `message` with a 64-byte LeanSphincs secret key. */
function sign(
	message: Uint8Array,
	secretKey: Uint8Array,
	preset: LeanSphincsPreset = '128f',
	optRand?: Uint8Array,
): Uint8Array {
	if (secretKey.length !== SECRET_KEY_LENGTH) {
		throw new RangeError(`LeanSphincs secretKey must be ${SECRET_KEY_LENGTH} bytes, got ${secretKey.length}`)
	}
	if (optRand !== undefined && optRand.length !== N) {
		throw new RangeError(`LeanSphincs optRand must be ${N} bytes, got ${optRand.length}`)
	}
	const p = resolvePreset(preset)
	const skSeed = secretKey.subarray(0, N)
	const skPrf = secretKey.subarray(N, 2 * N)
	const pkSeed = secretKey.subarray(2 * N, 3 * N)
	const pkRoot = secretKey.subarray(3 * N, 4 * N)
	const ctx = createCtx(pkSeed, p.id)

	const r = prfMsg(skPrf, optRand ?? pkSeed, message, p.id)
	const totalBits = p.forsK * p.forsA + p.h
	const digest = hMsgExpand(r, pkSeed, pkRoot, message, p.id, Math.ceil(totalBits / 8))

	const forsBits = p.forsK * p.forsA
	const treeBits = p.h - p.hp
	const treeAddr = extractBits(digest, forsBits, treeBits)
	const leafIdx = Number(extractBits(digest, forsBits + treeBits, p.hp))

	const sig = new Uint8Array(p.sigBytes)
	sig.set(r, 0)
	let pos = N

	// 1. FORS
	const forsBuf = createForsRootsBuf(ctx, treeAddr, leafIdx, p.forsK)
	const forsTreeSigLen = (1 + p.forsA) * N
	for (let k = 0; k < p.forsK; k++) {
		const idx = Number(extractBits(digest, k * p.forsA, p.forsA))
		forsTreeSignInto(ctx, skSeed, treeAddr, leafIdx, k, p.forsA, idx, sig, pos, forsBuf, ADRS_PREFIX_LEN + k * N)
		pos += forsTreeSigLen
	}
	let curRoot: Uint8Array = keccakBytes(forsBuf).slice(0, N)

	// 2. Hypertree XMSS (reuses WOTS+ leaf public key computed during wotsSignAndPk)
	let curTree = treeAddr
	let curLeaf = leafIdx
	const leafMask = (1n << BigInt(p.hp)) - 1n
	for (let layer = 0; layer < p.d; layer++) {
		const leafPk = wotsSignAndPk(ctx, skSeed, curRoot, layer, curTree, curLeaf, sig, pos)
		pos += WOTS_LEN * N
		curRoot = xmssRootAndAuth(ctx, skSeed, layer, curTree, p.hp, curLeaf, sig, pos, leafPk)
		pos += p.hp * N
		curLeaf = Number(curTree & leafMask)
		curTree >>= BigInt(p.hp)
	}

	return sig
}

/** Verify a LeanSphincs signature against `message` and `publicKey`. Returns `false` for invalid inputs. */
function verify(
	signature: Uint8Array,
	message: Uint8Array,
	publicKey: Uint8Array,
	preset: LeanSphincsPreset = '128f',
): boolean {
	if (preset !== '128f' && preset !== '128s') return false
	const p = PRESETS[preset]
	if (signature.length !== p.sigBytes || publicKey.length !== PUBLIC_KEY_LENGTH) return false
	const pkSeed = publicKey.subarray(0, N)
	const pkRoot = publicKey.subarray(N, 2 * N)
	const ctx = createCtx(pkSeed, p.id)

	const r = signature.subarray(0, N)
	let pos = N
	const totalBits = p.forsK * p.forsA + p.h
	const digest = hMsgExpand(r, pkSeed, pkRoot, message, p.id, Math.ceil(totalBits / 8))

	const forsBits = p.forsK * p.forsA
	const treeBits = p.h - p.hp
	const treeAddr = extractBits(digest, forsBits, treeBits)
	const leafIdx = Number(extractBits(digest, forsBits + treeBits, p.hp))

	const forsBuf = createForsRootsBuf(ctx, treeAddr, leafIdx, p.forsK)
	const forsTreeSigLen = (1 + p.forsA) * N
	for (let k = 0; k < p.forsK; k++) {
		const idx = Number(extractBits(digest, k * p.forsA, p.forsA))
		forsTreeRootFromSigInto(ctx, treeAddr, leafIdx, k, p.forsA, idx, signature, pos, forsBuf, ADRS_PREFIX_LEN + k * N)
		pos += forsTreeSigLen
	}
	let curRoot: Uint8Array = keccakBytes(forsBuf).slice(0, N)

	let curTree = treeAddr
	let curLeaf = leafIdx
	const leafMask = (1n << BigInt(p.hp)) - 1n
	for (let layer = 0; layer < p.d; layer++) {
		const wotsPk = wotsPkFromSig(ctx, curRoot, signature, pos, layer, curTree, curLeaf)
		pos += WOTS_LEN * N
		curRoot = xmssRootFromAuth(ctx, wotsPk, curLeaf, signature, pos, p.hp, layer, curTree)
		pos += p.hp * N
		curLeaf = Number(curTree & leafMask)
		curTree >>= BigInt(p.hp)
	}

	return constantTimeEqual(curRoot, pkRoot)
}

/** Derive the 20-byte Ethereum address (`keccak256(publicKey)[12..32]`) for a LeanSphincs public key. */
function deriveAddress(publicKey: Uint8Array): `0x${string}` {
	if (publicKey.length !== PUBLIC_KEY_LENGTH) {
		throw new RangeError(`LeanSphincs publicKey must be ${PUBLIC_KEY_LENGTH} bytes, got ${publicKey.length}`)
	}
	const digest = keccakBytes(publicKey)
	let hex = '0x'
	for (let i = 12; i < 32; i++) hex += (digest[i] as number).toString(16).padStart(2, '0')
	return hex as `0x${string}`
}

/**
 * Keccak-256 stateless hash-based signatures (WOTS+ / XMSS / FORS),
 * byte-for-byte identical to `packages/voltaire-zig/src/crypto/lean_sphincs.zig`.
 */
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
} as const
