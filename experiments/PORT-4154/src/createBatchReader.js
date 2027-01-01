const AGGREGATE3 = '0x82ad56cb'

/** @param {number} value */
const word = (value) => value.toString(16).padStart(64, '0')

/** ABI-encoded `Call3` tuples, kept because each read's call data never changes. @type {WeakMap<object, string>} */
const tuples = new WeakMap()

/** @param {{ to: string, data: string }} call */
const tupleOf = (call) => {
	let tuple = tuples.get(call)
	if (tuple === undefined) {
		const data = call.data.slice(2)
		tuple =
			call.to.slice(2).toLowerCase().padStart(64, '0') +
			word(1) + // allowFailure
			word(96) +
			word(data.length / 2) +
			data.padEnd(Math.ceil(data.length / 64) * 64, '0')
		tuples.set(call, tuple)
	}
	return tuple
}

/** Encode `aggregate3(Call3[])`. @param {ReadonlyArray<{ to: string, data: string }>} calls */
export const encodeAggregate3 = (calls) => {
	const heads = []
	const tails = []
	let offset = calls.length * 32
	for (const call of calls) {
		const tuple = tupleOf(call)
		heads.push(word(offset))
		tails.push(tuple)
		offset += tuple.length / 2
	}
	return AGGREGATE3 + word(32) + word(calls.length) + heads.join('') + tails.join('')
}

/**
 * Decode `Result[]`. @param {string} raw @param {number} count
 * @returns {Array<{ success: boolean, returnData: string }>}
 */
export const decodeAggregate3 = (raw, count) => {
	const at = (/** @type {number} */ byte) => {
		const text = raw.slice(2 + byte * 2, 66 + byte * 2)
		if (text.length !== 64) throw new Error('Truncated aggregate3 result')
		return Number.parseInt(text, 16)
	}
	if (at(at(0)) !== count) throw new Error('aggregate3 returned a different number of results')
	const base = at(0) + 32
	return Array.from({ length: count }, (_, i) => {
		const tuple = base + at(base + i * 32)
		const bytes = tuple + at(tuple + 32)
		const start = 66 + bytes * 2
		const end = start + at(bytes) * 2
		if (end > raw.length) throw new Error('Truncated aggregate3 result')
		return { success: at(tuple) === 1, returnData: `0x${raw.slice(start, end)}` }
	})
}

/**
 * Run pre-encoded reads through Multicall3 and return undecoded results.
 * This is also the "best polling" baseline: each call is encoded once and results are compared as bytes.
 * `msg.sender` and `tx.origin` are the Multicall3 address.
 * @param {{ request: (r: {method: string, params?: any}) => Promise<any>, multicallAddress: string, batchSize?: number }} options
 */
export const createBatchReader =
	({ request, multicallAddress, batchSize = 500 }) =>
	/**
	 * @param {ReadonlyArray<{to: string, data: string}>} calls
	 * @returns {Promise<Array<{success: boolean, returnData: string}>>}
	 */
	async (calls) => {
		const chunks = []
		for (let i = 0; i < calls.length; i += batchSize) chunks.push(calls.slice(i, i + batchSize))
		const results = await Promise.all(
			chunks.map(async (part) =>
				decodeAggregate3(
					await request({
						method: 'eth_call',
						params: [{ from: multicallAddress, to: multicallAddress, data: encodeAggregate3(part) }, 'latest'],
					}),
					part.length,
				),
			),
		)
		return results.flat()
	}
