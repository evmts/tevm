import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { createBatchReader } from './createBatchReader.js'
import { readsVolatileState, VOLATILE_NAMES } from './readsVolatileState.js'

/**
 * @typedef {{ abi: any, functionName: string, address: string, args?: ReadonlyArray<unknown> }} ReadAction
 *   What `createContract(...).read.fn(...)` returns.
 * @typedef {{ status: 'success', value: unknown } | { status: 'failure', data: string }} ReadState
 * @typedef {{
 *   index: number, action: ReadAction, to: string, data: string, raw: string | undefined,
 *   mode: 'new' | 'tracked' | 'volatile', keys: string[], streak: number, sleep: number, clean: number,
 * }} Read
 */

const CALL_GAS = '0xf42400' // 16,000,000: below the Osaka per-transaction cap.
const DELEGATION_PREFIX = '0xef0100'

/** @template T @param {ReadonlyArray<T>} items @param {number} size */
const chunk = (items, size) => {
	const out = []
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
	return out
}

/**
 * Keep many contract reads current without running them again.
 *
 * Each read records the storage slots and code it used. A refresh asks the node for the current value of those slots
 * and runs only the reads whose inputs changed. If every input of a deterministic call is equal, its output is equal,
 * so no event schema, write log or reorg handling is needed. A read that uses the clock, a balance or another block
 * value runs on every refresh.
 *
 * The state must not be edited out of band (for example `anvil_setStorageAt`) while a refresh is in flight.
 * A block that arrives during a refresh is detected, and the refresh runs again.
 *
 * @param {{
 *   client: { request: (r: any) => Promise<any> },
 *   reads: ReadonlyArray<ReadAction>,
 *   multicallAddress: string,
 *   onChange?: (changes: Array<{ index: number, state: ReadState }>) => void,
 *   batchSize?: number,
 *   slotsPerRequest?: number,
 *   capturesPerRefresh?: number,
 *   volatileNames?: ReadonlySet<string>,
 * }} options `capturesPerRefresh` is a maximum: fewer are recorded while recorded reads go stale soon after.
 * `slotsPerRequest` defaults to go-ethereum's limit of 1024. `volatileNames` exists for negative controls.
 */
export const createLiveReads = ({
	client,
	reads: actions,
	multicallAddress,
	onChange,
	batchSize,
	slotsPerRequest = 1024,
	capturesPerRefresh = Math.max(16, Math.ceil(actions.length / 10)),
	volatileNames = VOLATILE_NAMES,
}) => {
	const request = client.request
	const runBatch = createBatchReader({ request, multicallAddress, ...(batchSize ? { batchSize } : {}) })

	/** @type {Read[]} */
	const reads = actions.map((action, index) => ({
		index,
		action,
		to: action.address.toLowerCase(),
		data: encodeFunctionData(action),
		raw: undefined,
		mode: 'new',
		keys: [],
		streak: 0,
		sleep: 0,
		clean: 0,
	}))
	/** Reads with no usable dependency record. They run on every refresh. @type {Set<Read>} */
	const untracked = new Set(reads)
	/** `address:slot` for storage, `address` for code. @type {Map<string, { value: string, readers: Set<Read> }>} */
	const inputs = new Map()
	/** @type {Map<string, boolean>} */
	const volatileCode = new Map()
	/** Reads to record in the next refresh. Halved while records do not last, doubled while they do. */
	let budget = capturesPerRefresh
	let lastCaptured = 0
	const stats = { refreshes: 0, executed: 0, captured: 0, traced: 0, retries: 0 }

	/** @param {Read} read */
	const untrack = (read) => {
		for (const key of read.keys) {
			const input = inputs.get(key)
			if (!input) continue
			input.readers.delete(read)
			if (input.readers.size === 0) inputs.delete(key)
		}
		read.keys = []
		read.mode = 'new'
		untracked.add(read)
	}

	const head = async () => (await request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).hash

	/**
	 * Read the current value of each input key.
	 * @param {Iterable<string>} keys
	 * @returns {Promise<Map<string, string>>}
	 */
	const readInputs = async (keys) => {
		const slots = []
		const accounts = []
		for (const key of keys) (key.length === 42 ? accounts : slots).push(key)
		/** @type {Map<string, string>} */
		const values = new Map()
		await Promise.all([
			...chunk(slots, slotsPerRequest).map(async (part) => {
				/** @type {Record<string, string[]>} */
				const query = {}
				for (const key of part) (query[key.slice(0, 42)] ??= []).push(key.slice(43))
				const result = await request({ method: 'eth_getStorageValues', params: [query, 'latest'] })
				for (const address in query)
					for (let i = 0; i < query[address].length; i++) {
						const value = result[address]?.[i]
						if (typeof value !== 'string') throw new Error(`eth_getStorageValues omitted ${address}`)
						values.set(`${address}:${query[address][i]}`, value)
					}
			}),
			...accounts.map(async (address) => {
				values.set(address, await request({ method: 'eth_getCode', params: [address, 'latest'] }))
			}),
		])
		return values
	}

	/** @param {string} code */
	const mayBeVolatile = (code) => {
		let result = volatileCode.get(code)
		if (result === undefined) {
			result = readsVolatileState(code)
			volatileCode.set(code, result)
		}
		return result
	}

	/**
	 * Record the inputs of each read. The caller must run the reads afterwards: a value newer than its recorded inputs
	 * is safe, because the next refresh sees the difference. An older value would stay stale.
	 * @param {Read[]} targets
	 */
	const capture = async (targets) => {
		/** @type {Map<string, string>} */
		const known = new Map()
		const load = async (/** @type {Iterable<string>} */ keys) => {
			const missing = new Set()
			for (const key of keys) if (!known.has(key)) missing.add(key)
			if (missing.size) for (const [key, value] of await readInputs(missing)) known.set(key, value)
		}
		const lists = await Promise.all(
			targets.map((read) =>
				request({
					method: 'eth_createAccessList',
					params: [{ from: multicallAddress, to: read.to, data: read.data, gas: CALL_GAS }, 'latest'],
				}),
			),
		)
		const accounts = targets.map(
			(read, i) => new Set([read.to, ...lists[i].accessList.map((/** @type {any} */ e) => e.address.toLowerCase())]),
		)
		await load(accounts.flatMap((set) => [...set]))
		// An EIP-7702 account runs its delegate's code, which an access list need not name.
		for (const set of accounts)
			for (const address of [...set]) {
				const code = /** @type {string} */ (known.get(address))
				if (code.startsWith(DELEGATION_PREFIX)) set.add(`0x${code.slice(8, 48)}`)
			}
		await load(accounts.flatMap((set) => [...set]))

		await Promise.all(
			targets.map(async (read, i) => {
				stats.captured++
				if ([...accounts[i]].some((address) => mayBeVolatile(/** @type {string} */ (known.get(address))))) {
					// The code contains a volatile opcode somewhere. Only a trace shows if this call reaches it.
					stats.traced++
					const trace = await request({
						method: 'debug_traceCall',
						params: [
							{ from: multicallAddress, to: read.to, data: read.data, gas: CALL_GAS },
							'latest',
							{ disableStorage: true, disableStack: true },
						],
					})
					if (trace.truncated || trace.structLogs.some((/** @type {any} */ log) => volatileNames.has(log.op))) {
						read.mode = 'volatile'
						return
					}
				}
				read.mode = 'tracked'
				read.keys = [...accounts[i]]
				for (const entry of lists[i].accessList)
					for (const slot of entry.storageKeys) read.keys.push(`${entry.address.toLowerCase()}:${slot}`)
			}),
		)
		const tracked = targets.filter((read) => read.mode === 'tracked')
		await load(tracked.flatMap((read) => read.keys))
		for (const read of tracked) {
			for (const key of read.keys) {
				let input = inputs.get(key)
				if (!input) inputs.set(key, (input = { value: /** @type {string} */ (known.get(key)), readers: new Set() }))
				input.readers.add(read)
			}
			untracked.delete(read)
		}
	}

	/** Reads that changed since the last successful refresh. A failed refresh keeps them for the next one. */
	const changed = /** @type {Set<Read>} */ (new Set())

	/** @param {boolean} all */
	const attempt = async (all) => {
		const before = await head()
		/** @type {Set<Read>} */
		const dirty = new Set()
		for (const [key, value] of await readInputs(inputs.keys())) {
			const input = inputs.get(key)
			if (!input || input.value === value) continue
			for (const read of input.readers) dirty.add(read)
			input.value = value
		}
		let wasted = 0
		for (const read of dirty) if (read.clean < 4) wasted++
		budget = wasted * 2 > lastCaptured ? Math.max(4, budget >> 1) : Math.min(capturesPerRefresh, budget * 2)
		for (const read of dirty) {
			untrack(read)
			// A read that keeps changing costs less to run than to record, so record it less often.
			read.sleep = Math.min(2 ** read.streak - 1, 63)
			read.streak++
			read.clean = 0
		}
		const run = [...untracked]
		const targets = []
		for (const read of run) {
			if (read.mode !== 'new') continue
			if (read.sleep > 0 && !all) read.sleep--
			else if (all || targets.length < budget) targets.push(read)
		}
		lastCaptured = targets.length
		try {
			if (targets.length) await capture(targets)
			const results = run.length ? await runBatch(run) : []
			stats.executed += run.length
			run.forEach((read, i) => {
				const raw = (results[i].success ? '1' : '0') + results[i].returnData
				if (raw === read.raw) return
				read.raw = raw
				changed.add(read)
			})
			if ((await head()) === before) return true
		} catch (error) {
			for (const read of run) untrack(read)
			throw error
		}
		// A block arrived: inputs and values can be from different states.
		for (const read of run) untrack(read)
		return false
	}

	/** @param {Read} read @returns {ReadState} */
	const decode = (read) => {
		if (read.raw === undefined) throw new Error('Call refresh() before get()')
		const data = /** @type {any} */ (read.raw.slice(1))
		if (read.raw[0] === '0') return { status: 'failure', data }
		return { status: 'success', value: decodeFunctionResult({ ...read.action, data }) }
	}

	/** @param {boolean} all */
	const refreshOnce = async (all) => {
		stats.refreshes++
		for (let tries = 0; !(await attempt(all)); tries++) {
			stats.retries++
			if (tries === 4) throw new Error('Blocks arrived during 5 consecutive refresh attempts')
		}
		for (const read of reads) if (read.mode === 'tracked' && ++read.clean === 8) read.streak = 0
		const changes = [...changed].map((read) => ({ index: read.index, state: decode(read) }))
		changed.clear()
		if (changes.length) onChange?.(changes)
		return changes
	}

	/** @type {Promise<unknown>} */
	let queue = Promise.resolve()
	/** @param {boolean} all */
	const refresh = (all) => {
		const next = queue.then(() => refreshOnce(all))
		queue = next.catch(() => {})
		return next
	}

	return {
		/** Bring every read up to the latest block and return the reads whose result changed. */
		refresh: () => refresh(false),
		/** Like `refresh`, but record inputs for every read now instead of a few per refresh. */
		warm: () => refresh(true),
		/** @param {number} index */
		get: (index) => decode(reads[index]),
		stats: () => ({
			...stats,
			inputs: inputs.size,
			tracked: reads.length - untracked.size,
			volatile: reads.filter((r) => r.mode === 'volatile').length,
		}),
	}
}
