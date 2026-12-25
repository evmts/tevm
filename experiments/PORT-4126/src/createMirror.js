import { keccak256 } from 'viem'
import { classifyCode } from './classifyCode.js'
import { readLatestState } from './createStateReader.js'

const word = (/** @type {string} */ hex) => `0x${hex.slice(2).padStart(64, '0')}`
const EMPTY_CODE_HASH = '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'
/** The engine reads slots one at a time and never compares this. */
const EMPTY_ROOT = '0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421'
const ZERO_WORD = `0x${'0'.repeat(64)}`
/** EIP-4788. Its two ring slots for the speculative block are overwritten before any transaction runs. */
const BEACON_ROOTS = '0x000f3df6d732807ef1319fb7b8bb8522d0beac02'
const ZERO = '0x0000000000000000000000000000000000000000'

/** Large enough to pass balance checks, small enough not to overflow. */
const GUESS = `0x${(1n << 112n).toString(16).padStart(64, '0')}`

/**
 * @typedef {{balance: string, nonce: string, codeHash: string, code: string, fixed?: boolean,
 *   slots: Map<string, string>, used: number}} MirrorAccount
 * @typedef {{number: string, hash: string, parentHash: string, timestamp: string, [key: string]: unknown}} Header
 * @typedef {{header: Header, accounts: Map<string, MirrorAccount>}} MirrorState
 * @typedef {Map<string, Set<string>>} Keys Slots by lowercase address.
 */

/**
 * Hold every upstream value the local EVM has read, at exactly one block.
 *
 * `advance` re-reads all tracked keys. Values are absolute, never deltas, so a reorg cannot corrupt them.
 * @param {(method: string, params: unknown[]) => Promise<any>} upstream
 * @param {{retainBlocks?: number}} [options]
 */
export function createMirror(upstream, { retainBlocks = 32 } = {}) {
	/** @type {MirrorState | undefined} */
	let state
	let generation = 0
	let misses = 0
	let bulkReads = true
	/** @type {(() => Promise<unknown>) | undefined} */
	let scout
	const at = (/** @type {MirrorState} */ target) => ({ blockHash: target.header.hash })

	/** @param {MirrorState} target @param {string} address @param {string[]} slots */
	const download = async (target, address, slots) => {
		const known = target.accounts.get(address)
		const [values, head] = await Promise.all([
			Promise.all(slots.map((slot) => upstream('eth_getStorageAt', [address, slot, at(target)]))),
			known
				? undefined
				: Promise.all(
						['eth_getCode', 'eth_getBalance', 'eth_getTransactionCount'].map((method) =>
							upstream(method, [address, at(target)]),
						),
					),
		])
		// Look the account up after the await: a concurrent download may have added it.
		let account = target.accounts.get(address)
		if (!account) {
			const [code, balance, nonce] = /** @type {string[]} */ (head)
			const codeHash = keccak256(/** @type {`0x${string}`} */ (code))
			account = {
				code: code ?? '0x',
				balance: balance ?? '0x0',
				nonce: nonce ?? '0x0',
				codeHash,
				slots: new Map(),
				used: generation,
			}
		}
		for (const [index, slot] of slots.entries()) account.slots.set(slot, word(values[index]))
		target.accounts.set(address, account)
	}
	/** @type {WeakMap<MirrorState, Map<string, Promise<void>>>} */
	const downloads = new WeakMap()
	/** Download absent keys, joining downloads already in flight. @param {MirrorState} target @param {Keys} keys */
	const load = async (target, keys) => {
		const inflight = downloads.get(target) ?? new Map()
		downloads.set(target, inflight)
		const waits = []
		for (const [address, slots] of keys) {
			const known = target.accounts.get(address)
			const wanted = [...slots].filter((slot) => !known?.slots.has(slot))
			const fresh = wanted.filter((slot) => !inflight.has(address + slot))
			for (const slot of wanted) waits.push(inflight.get(address + slot))
			if (!known) waits.push(inflight.get(address))
			if (fresh.length === 0 && (known || inflight.has(address))) continue
			const claimed = [...fresh.map((slot) => address + slot), ...(known ? [] : [address])]
			const run = download(target, address, fresh).finally(() => {
				for (const key of claimed) inflight.delete(key)
			})
			for (const key of claimed) inflight.set(key, run)
			waits.push(run)
		}
		await Promise.all(waits)
	}
	/** @param {string} method @param {any[]} params @returns {[string, string[]]} */
	const target = (method, params) => [params[0].toLowerCase(), method === 'eth_getProof' ? params[1].map(word) : []]
	/** @param {string} method @param {MirrorAccount} account @param {string} address @param {string[]} slots @param {string} absent */
	const answer = (method, account, address, slots, absent) => {
		if (method === 'eth_getBalance') return account.balance
		if (method === 'eth_getTransactionCount') return account.nonce
		if (method === 'eth_getCode') return account.code
		const { balance, nonce, codeHash } = account
		const storageProof = slots.map((key) => ({ key, value: account.slots.get(key) ?? absent, proof: [] }))
		return { address, balance, nonce, codeHash, storageHash: EMPTY_ROOT, accountProof: [], storageProof }
	}
	const STATE_METHODS = ['eth_getProof', 'eth_getCode', 'eth_getBalance', 'eth_getTransactionCount']

	return {
		get state() {
			if (!state) throw new Error('The replica has not synced yet')
			return state
		},
		get misses() {
			return misses
		},
		/** @param {MirrorState} next */
		commit(next) {
			state = next
			generation++
		},
		/** @param {MirrorState} into @param {Keys} keys */
		load,
		/** Wait for every download into a state, including guesses still being replaced. @param {MirrorState} into */
		settled: (into) => Promise.all(downloads.get(into)?.values() ?? []),
		/** Offer a dry run that finds an operation's keys ahead of it. It starts only if the operation misses. @param {() => Promise<unknown>} run */
		onMiss(run) {
			scout = run
		},
		/** Read every tracked key at whatever block is latest. Call in the same tick as the header request. @param {string[]} senders */
		async readLatest(senders) {
			if (!state || !bulkReads) return undefined
			const contracts = new Map()
			const accounts = []
			for (const [address, account] of state.accounts) {
				if (account.code === '0x') accounts.push(address)
				else if ((account.fixed ??= classifyCode(account.code).fixed)) contracts.set(address, [...account.slots.keys()])
			}
			try {
				const [nonces, latest] = await Promise.all([
					Promise.all(senders.map((address) => upstream('eth_getTransactionCount', [address, 'latest']))),
					readLatestState(upstream, contracts, accounts),
				])
				return { ...latest, nonces: new Map(senders.map((address, index) => [address, nonces[index]])) }
			} catch (error) {
				// Without code overrides, single reads still work. Stop asking only if the node said it cannot.
				const { code } = /** @type {{code?: unknown}} */ (error)
				if (code === -32601 || code === -32602 || error instanceof TypeError) bulkReads = false
				return undefined
			}
		},
		/**
		 * @param {Header} header
		 * @param {Awaited<ReturnType<typeof this.readLatest>>} latest
		 * @param {boolean} extendsPrevious Whether `header` descends from the mirrored block.
		 * @param {Keys} [extra] Keys to add.
		 * @param {Set<string>} [pinned] Addresses exempt from expiry.
		 * @param {(next: MirrorState) => Promise<unknown>} [alongside] More downloads to run in parallel.
		 * @returns {Promise<MirrorState>}
		 */
		async advance(header, latest, extendsPrevious, extra = new Map(), pinned = new Set(), alongside = undefined) {
			/** @type {MirrorState} */
			const next = { header, accounts: new Map() }
			const bulk = extendsPrevious && latest?.matches(header) ? latest : undefined
			/** @type {Keys} */
			const rest = new Map()
			for (const [address, account] of state?.accounts ?? []) {
				if (generation - account.used > retainBlocks && !pinned.has(address)) continue
				const read = bulk?.balances.get(address)
				const sameCode = read?.codeHash === undefined || [ZERO_WORD, EMPTY_CODE_HASH].includes(read.codeHash)
				if (read && sameCode) {
					const { balance } = read
					const nonce = bulk?.nonces.get(address) ?? account.nonce
					const slots = bulk?.storage.get(address) ?? new Map()
					next.accounts.set(address, { ...account, balance, nonce, slots })
				} else rest.set(address, new Set(account.slots.keys()))
			}
			for (const [address, slots] of extra) rest.set(address, new Set([...(rest.get(address) ?? []), ...slots]))
			// The speculative block always touches these, so never let the first write wait for them.
			for (const address of [BEACON_ROOTS, ZERO])
				if (!next.accounts.has(address)) rest.set(address, rest.get(address) ?? new Set())
			await Promise.all([load(next, rest), alongside?.(next)])
			return next
		},
		/**
		 * Answer one JSON-RPC request from the local EVM's fork backend, going upstream only for unseen keys.
		 * @param {{method: string, params: any[]}} request
		 */
		async serve({ method, params }) {
			const current = this.state
			if (method === 'eth_getBlockByNumber' && BigInt(params[0]) === BigInt(current.header.number))
				return current.header
			if (!STATE_METHODS.includes(method)) {
				misses++
				return upstream(method, params)
			}
			const [address, slots] = target(method, params)
			const needed = address === BEACON_ROOTS ? [] : slots
			const known = current.accounts.get(address)
			if (!known || needed.some((slot) => !known.slots.has(slot))) {
				misses++
				const downloading = load(current, new Map([[address, new Set(needed)]]))
				scout?.().catch(() => undefined)
				scout = undefined
				await downloading
			}
			const account = /** @type {MirrorAccount} */ (current.accounts.get(address))
			account.used = generation
			return answer(method, account, address, slots, ZERO_WORD)
		},
		/**
		 * Answer a dry run. Unknown storage gets a guess at once while the real value downloads, so one run exposes many
		 * keys in parallel. Only `load` writes to the mirror, so a guess never reaches a result.
		 * @param {MirrorState} into
		 * @param {{method: string, params: any[]}} request
		 */
		async guess(into, { method, params }) {
			if (method === 'eth_getBlockByNumber') return into.header
			if (!STATE_METHODS.includes(method)) return upstream(method, params)
			const [address, slots] = target(method, params)
			const downloading = load(into, new Map([[address, new Set(slots)]]))
			if (!into.accounts.has(address)) await downloading
			else downloading.catch(() => undefined)
			return answer(method, /** @type {MirrorAccount} */ (into.accounts.get(address)), address, slots, GUESS)
		},
	}
}
