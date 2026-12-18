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

/** Look up preset parameters safely without prototype leakage. */
export function resolvePreset(preset: LeanSphincsPreset): LeanSphincsParams {
	if (preset === '128f') return PRESETS['128f']
	if (preset === '128s') return PRESETS['128s']
	throw new RangeError(`Unknown LeanSphincs preset: ${String(preset)}`)
}
