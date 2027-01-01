const quantity = (/** @type {string} */ value) => `0x${BigInt(value).toString(16)}`
const word = (/** @type {bigint} */ value) => value.toString(16).padStart(64, '0')
/** An address nothing uses; its code exists only inside the overridden call. */
const READER = '0x00000000000000000000000000000000004126aa'
const HEADER_WORDS = 5
const MAX_SLOTS = 4000

/**
 * Runtime that answers calldata [slot, ...] with [value, ...].
 *   i = 0; while (i != calldatasize) { mstore(i, sload(calldataload(i))); i += 32 }; return(0, i)
 */
const SLOAD_LOOP = '0x5f5b80361460135780355481526020016001565b5ff3'

/**
 * Assemble one call that returns the block it ran on, every requested slot, and each account's balance
 * and code hash.
 * @param {[string, string[]][]} contracts
 * @param {string[]} accounts
 */
function assemble(contracts, accounts) {
	const push = (/** @type {number} */ value) => `62${value.toString(16).padStart(6, '0')}`
	const store = (/** @type {string} */ expression, /** @type {number} */ index) => `${expression}${push(index * 32)}52`
	// number, timestamp, prevrandao, coinbase, blockhash(number - 1)
	let head = ['43', '42', '44', '41', '60014303' + '40'].map((op, index) => store(op, index)).join('')
	let next = HEADER_WORDS
	/** @param {number} dataStart @param {number} fail */
	const body = (dataStart, fail) => {
		let code = ''
		let out = HEADER_WORDS
		let data = dataStart
		for (const [address, slots] of contracts) {
			const size = push(slots.length * 32)
			const at = push(out * 32)
			code += `${size}${push(data)}${at}39` // codecopy the slot list to where the values will land
			code += `${size}${at}${size}${at}73${address.slice(2)}5afa15${push(fail)}57`
			out += slots.length
			code += store(`73${address.slice(2)}31`, out++)
			data += slots.length * 32
		}
		for (const address of accounts) {
			code += store(`73${address.slice(2)}31`, out++)
			code += store(`73${address.slice(2)}3f`, out++)
		}
		next = out
		return `${code}${push(out * 32)}5ff3`
	}
	const fail = (head.length + body(0, 0).length) / 2
	const tail = '5b5f5ffd'
	head += body(fail + tail.length / 2, fail) + tail
	return {
		code: `0x${head}${contracts.flatMap(([, slots]) => slots.map((slot) => slot.slice(2))).join('')}`,
		words: next,
	}
}

/**
 * Read tracked state at the latest block with one `eth_call`, by overriding code, never state.
 * This replaces one request per slot.
 * @param {(method: string, params: unknown[]) => Promise<any>} upstream
 * @param {Map<string, string[]>} contracts Addresses that hold code, with the slots to read.
 * @param {string[]} accounts Addresses without code.
 */
export async function readLatestState(upstream, contracts, accounts) {
	/** @type {{contracts: [string, string[]][], accounts: string[], size: number}[]} */
	const chunks = [{ contracts: [], accounts, size: accounts.length }]
	for (const [address, slots] of contracts)
		for (let start = 0; start === 0 || start < slots.length; start += MAX_SLOTS) {
			const part = slots.slice(start, start + MAX_SLOTS)
			let chunk = /** @type {typeof chunks[number]} */ (chunks[chunks.length - 1])
			if (chunk.size > 0 && chunk.size + part.length > MAX_SLOTS) {
				chunk = { contracts: [], accounts: [], size: 0 }
				chunks.push(chunk)
			}
			chunk.contracts.push([address, part])
			chunk.size += part.length
		}
	/** @type {Map<string, Map<string, string>>} */
	const storage = new Map([...contracts.keys()].map((address) => [address, new Map()]))
	/** @type {Map<string, {balance: string, codeHash?: string}>} */
	const balances = new Map()
	/** @type {string[]} */
	const blocks = []
	await Promise.all(
		chunks.map(async (chunk) => {
			const { code, words } = assemble(chunk.contracts, chunk.accounts)
			const overrides = Object.fromEntries(chunk.contracts.map(([address]) => [address, { code: SLOAD_LOOP }]))
			const result = await upstream('eth_call', [{ to: READER }, 'latest', { ...overrides, [READER]: { code } }])
			if (result.length !== 2 + words * 64) throw new TypeError('The upstream node ignored code overrides')
			const at = (/** @type {number} */ index) => `0x${result.slice(2 + index * 64, 66 + index * 64)}`
			blocks.push(result.slice(2, 2 + HEADER_WORDS * 64))
			let index = HEADER_WORDS
			for (const [address, slots] of chunk.contracts) {
				for (const slot of slots) storage.get(address)?.set(slot, at(index++))
				balances.set(address, { balance: quantity(at(index++)) })
			}
			for (const address of chunk.accounts)
				balances.set(address, { balance: quantity(at(index++)), codeHash: at(index++) })
		}),
	)
	return {
		storage,
		balances,
		/** Whether every chunk ran on exactly this block. @param {any} header */
		matches: ({ number, timestamp, mixHash, miner, parentHash }) => {
			const expected = [number, timestamp, mixHash, miner, parentHash].map((value) => word(BigInt(value))).join('')
			return blocks.every((block) => block === expected)
		},
	}
}
