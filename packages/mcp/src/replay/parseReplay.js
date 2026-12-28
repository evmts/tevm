import { z } from 'zod'
import { MAX_REPLAY_GAS } from './maxReplayGas.js'
import { replayDigest } from './replayDigest.js'

/** @typedef {import('viem').Hex} Hex */

const address = /** @type {z.ZodType<Hex>} */ (z.string().regex(/^0x[0-9a-fA-F]{40}$/))
const bytes = /** @type {z.ZodType<Hex>} */ (z.string().regex(/^0x(?:[0-9a-fA-F]{2})*$/))
const word = /** @type {z.ZodType<Hex>} */ (z.string().regex(/^0x[0-9a-fA-F]{64}$/))
const quantity = /** @type {z.ZodType<Hex>} */ (z.string().regex(/^0x[0-9a-fA-F]{1,64}$/))
const bytesOrQuantity = /** @type {z.ZodType<Hex>} */ (z.string().regex(/^0x[0-9a-fA-F]{0,4096}$/))
const log = z.object({ address, topics: z.array(word).max(4), data: bytes })

const schema = z.object({
	format: z.literal('tevm-replay'),
	version: z.literal(1),
	generator: z.string().max(100),
	chainId: z.number().int().positive(),
	hardfork: z.string().regex(/^[a-z]{1,20}$/),
	transactionHash: word.optional(),
	block: z.object({
		number: quantity.refine((value) => BigInt(value) > 0n && BigInt(value) <= BigInt(Number.MAX_SAFE_INTEGER)),
		height: quantity.optional(),
		timestamp: quantity.refine((value) => BigInt(value) > 0n),
		coinbase: address,
		gasLimit: quantity,
		baseFeePerGas: quantity,
		prevRandao: word,
		// The engine never finishes opening a block whose parent hash is zero.
		parentHash: word.refine((value) => BigInt(value) !== 0n),
		parent: z.record(z.string().max(40), bytesOrQuantity),
	}),
	transaction: z.object({
		from: address,
		to: address.optional(),
		data: bytes,
		value: quantity,
		// A run cannot be interrupted, so its length is bounded.
		gas: quantity.refine((value) => BigInt(value) <= MAX_REPLAY_GAS, 'the gas limit is too high'),
		gasPrice: quantity.optional(),
		authorization: z
			.object({
				gas: quantity,
				refund: quantity,
				warm: z.array(address),
				accounts: z.array(z.object({ address, code: bytes, nonce: quantity })),
			})
			.optional(),
		accessList: z.array(z.object({ address, storageKeys: z.array(word) })).optional(),
		blobVersionedHashes: z.array(word).max(128).optional(),
	}),
	state: z.record(
		address,
		z.object({ balance: quantity, nonce: quantity, code: bytes, storage: z.record(word, word) }),
	),
	expected: z.object({
		status: z.enum(['success', 'reverted']),
		gasUsed: quantity,
		returnData: bytes,
		logs: z.array(log),
	}),
	receiptMatch: z
		.object({ level: z.enum(['exact', 'outcome', 'diverged', 'unverified']), detail: z.string().max(500) })
		.optional(),
	abis: z.record(address, z.array(z.record(z.string(), z.unknown()))),
	names: z.record(address, z.string().max(100)),
	guesses: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
	digest: z.string(),
})

/**
 * Validates the text of a replay file, including its digest.
 *
 * @param {string} text - File contents.
 * @returns {Promise<import('./types.js').ReplayBundle>} Validated bundle.
 * @throws {Error} When the file is not a replay, has an unsupported version, or was changed after export.
 *
 * @example
 * ```js
 * import { readFile } from 'node:fs/promises'
 * import { parseReplay } from './parseReplay.js'
 *
 * const bundle = await parseReplay(await readFile('revert.tevm.json', 'utf8'))
 * ```
 */
export const parseReplay = async (text) => {
	/** @type {any} */
	let raw
	try {
		raw = JSON.parse(text)
	} catch {
		throw new Error('This file is not JSON.')
	}
	if (raw?.format !== 'tevm-replay') throw new Error('This file is not a Tevm replay.')
	if (raw.version !== 1)
		throw new Error(`Replay version ${String(raw.version).slice(0, 20)} is not supported. Update @tevm/mcp.`)
	const parsed = schema.safeParse(raw)
	if (!parsed.success) {
		const issue = parsed.error.issues[0]
		throw new Error(`The replay is invalid at ${issue?.path.join('.') || 'the top level'}: ${issue?.message}`)
	}
	if ((await replayDigest(raw)) !== parsed.data.digest)
		throw new Error('The replay was changed after it was exported (digest mismatch).')
	return /** @type {import('./types.js').ReplayBundle} */ (/** @type {unknown} */ (parsed.data))
}
