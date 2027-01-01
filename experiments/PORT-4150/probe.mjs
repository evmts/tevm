import { P256_VECTOR } from './p256Vector.mjs'

/** @param {number} value @param {number} bytes */
const be = (value, bytes) => value.toString(16).padStart(bytes * 2, '0')
/** @param {number} value */
const push2 = (value) => `61${be(value, 2)}`

// Abort the frame when the top of the stack is non-zero. Offset 0 is never a JUMPDEST, so the jump
// is an exceptional halt on every hardfork (REVERT would need Byzantium).
const FAIL_IF = '600057'

/** Halt unless running `op` (a net push of one word) costs at least `floor` gas. @param {string} op @param {number} floor */
const costsAtLeast = (op, floor) => `5a${op}505a9003${push2(floor)}11${FAIL_IF}`

/** CALL precompile `address`, memory [0, size) in, [0x100, 0x100 + out) out. @param {number} address @param {number} size @param {number} out */
const callPrecompile = (address, size, out) =>
	`${push2(out)}610100${push2(size)}60006000${push2(address)}61c350f115${FAIL_IF}`

/**
 * Observable execution rules in activation order. Each body runs in its own CALL frame of a throwaway
 * contract; the feature is present when the frame does not halt.
 * @type {ReadonlyArray<{ name: string, fork: string, body: (data: number) => string }>}
 */
export const FEATURES = [
	{ name: 'DELEGATECALL', fork: 'homestead', body: () => '60006000600060006000612710f4' },
	{ name: 'balance-repricing', fork: 'tangerineWhistle', body: () => costsAtLeast('60ff31', 300) },
	{
		name: 'exp-repricing',
		fork: 'spuriousDragon',
		body: () => costsAtLeast(`7f${'ff'.repeat(32)}60020a`, 1000),
	},
	{ name: 'RETURNDATASIZE', fork: 'byzantium', body: () => '3d' },
	{ name: 'STATICCALL', fork: 'byzantium', body: () => '6000600060006000600060fffa' },
	{ name: 'SHL', fork: 'petersburg', body: () => '600160011b' },
	{ name: 'EXTCODEHASH', fork: 'petersburg', body: () => '303f' },
	{ name: 'CREATE2', fork: 'petersburg', body: () => '6000600060006000f5' },
	{ name: 'CHAINID', fork: 'istanbul', body: () => '46' },
	{ name: 'SELFBALANCE', fork: 'istanbul', body: () => '47' },
	{ name: 'cold-sload', fork: 'berlin', body: () => costsAtLeast('600154', 1500) },
	{ name: 'BASEFEE', fork: 'london', body: () => '48' },
	{ name: 'PUSH0', fork: 'shanghai', body: () => '5f' },
	{ name: 'TLOAD', fork: 'cancun', body: () => '60005c' },
	{ name: 'MCOPY', fork: 'cancun', body: () => '6000600060005e' },
	{ name: 'BLOBHASH', fork: 'cancun', body: () => '600049' },
	{ name: 'BLOBBASEFEE', fork: 'cancun', body: () => '4a' },
	{
		// Infinity + infinity = infinity: the precompile clears the poisoned output word, whereas a call
		// to an empty account also succeeds but leaves it untouched.
		name: 'bls12-g1add',
		fork: 'prague',
		body: () => `600161010052${callPrecompile(0x0b, 256, 128)}61010051${FAIL_IF}`,
	},
	{ name: 'CLZ', fork: 'osaka', body: () => '60011e' },
	{
		name: 'p256verify',
		fork: 'osaka',
		body: (data) => `60a0${push2(data)}600039${callPrecompile(0x100, 160, 32)}6101005115${FAIL_IF}`,
	},
	{ name: 'SLOTNUM', fork: 'amsterdam', body: () => '4b' },
]

// The first control must succeed and the second must fail. Together they catch a failed CREATE (every
// CALL to address zero "succeeds"), gas starvation, and an upstream that fabricates a result.
const CONTROLS = [() => '6001', () => 'fe']
const MAGIC = '54524c31' // "TRL1"

const buildRuntime = () => {
	const bodies = [...CONTROLS, ...FEATURES.map((feature) => feature.body)]
	/** @param {number} data */
	const layout = (data) => {
		let code = '60003556'
		const entries = bodies.map((body) => {
			const entry = code.length / 2
			code += `5b${body(data)}00`
			return entry
		})
		return { code, entries }
	}
	const { code, entries } = layout(layout(0).code.length / 2)
	return { runtime: code + P256_VECTOR, entries }
}

const buildProbe = () => {
	const { runtime, entries } = buildRuntime()
	const size = runtime.length / 2
	/** @param {number} offset */
	const main = (offset) => {
		// mem[0..size) = init wrapper + runtime; address = CREATE(...); accumulator = 0
		let code = `${push2(size + 12)}${push2(offset)}600039${push2(size + 12)}60006000f06000`
		for (const entry of entries) {
			// mem[0] = entry; accumulator = accumulator * 2 + CALL(300000, address, 0, 0, 32, 0, 0)
			code += `${push2(entry)}600052${'6000'.repeat(2)}60206000600086620493e0f19060020201`
		}
		return `${code}7f${MAGIC}${'0'.repeat(56)}0160005260206000f3`
	}
	const wrapper = `${push2(size)}80600c6000396000f3`
	const offset = main(0).length / 2
	return `0x${main(offset)}${wrapper}${runtime}`
}

/** Contract-creation calldata for `eth_call`. Reads no contract state and never sends a transaction. */
export const PROBE = buildProbe()

/** @typedef {Readonly<Record<string, boolean>>} Fingerprint */

/**
 * Decode the word returned by {@link PROBE}.
 * @param {unknown} result
 * @returns {Fingerprint}
 * @throws {Error} When the word is malformed or a built-in control failed.
 */
export const decodeFingerprint = (result) => {
	if (typeof result !== 'string' || !new RegExp(`^0x${MAGIC}[0-9a-f]{56}$`, 'i').test(result))
		throw new Error(`chain rules probe returned an unusable result: ${JSON.stringify(result)?.slice(0, 80)}`)
	const width = FEATURES.length + CONTROLS.length
	const word = BigInt(`0x${result.slice(10)}`)
	const bits = word.toString(2).padStart(width, '0')
	if (bits.length !== width || bits[0] !== '1' || bits[1] !== '0')
		throw new Error('chain rules probe failed its built-in controls')
	return Object.freeze(Object.fromEntries(FEATURES.map(({ name }, i) => [name, bits[i + CONTROLS.length] === '1'])))
}
