import { classifyCode } from './classifyCode.js'
import { createMirror } from './createMirror.js'

const ZERO = '0x0000000000000000000000000000000000000000'
const ZERO_WORD = `0x${'0'.repeat(64)}`
const hex = (/** @type {bigint | number} */ value) => `0x${value.toString(16)}`
const word = (/** @type {string} */ value) => `0x${value.slice(2).padStart(64, '0')}`

/** The EIP-1559 base fee of the block after `header`. @param {any} header */
function nextBaseFee({ baseFeePerGas = '0x0', gasUsed, gasLimit }) {
	const fee = BigInt(baseFeePerGas)
	const target = BigInt(gasLimit) / 2n
	const used = BigInt(gasUsed)
	if (used === target) return fee
	if (used < target) return fee - (fee * (target - used)) / target / 8n
	const rise = (fee * (used - target)) / target / 8n
	return fee + (rise > 0n ? rise : 1n)
}

/**
 * @typedef {{from: string, to?: string, data?: string, value?: string, gas: string, nonce: string,
 *   maxFeePerGas: string, maxPriorityFeePerGas: string}} PendingTransaction
 * @typedef {{status: 'success' | 'reverted' | 'blocked', logs: {address: string, topics: string[], data: string}[],
 *   gasUsed: bigint, revertData?: string}} Prediction
 * @typedef {{ok: boolean, data: string, message?: string}} CallOutcome
 * @typedef {{accounts: Set<string>, volatile: boolean, values: Map<string, string | undefined>}} ReadSet
 */

/**
 * Run a local EVM over a one-block mirror of upstream state with pending transactions applied on top.
 *
 * Every state change is one path: reset to the mirrored block, then execute the pending list in a
 * single speculative block. Work that awaits the network happens before the lock, so calls keep
 * answering from the previous state while the next one downloads.
 * @param {{
 *   upstream: (method: string, params: unknown[]) => Promise<any>,
 *   createBackend: (options: any) => Promise<{rpc: (json: string) => any, close: () => void}>,
 *   chainId: number, hardfork?: string, wasm?: unknown, blockTime?: number, retainBlocks?: number,
 * }} options
 */
export function createReplica({ upstream, createBackend, chainId, hardfork, wasm, blockTime = 12, retainBlocks }) {
	const mirror = createMirror(upstream, retainBlocks === undefined ? {} : { retainBlocks })
	/** @type {ReturnType<typeof createEngine> | undefined} */
	let engine
	/** Values written by the pending transactions, keyed like {@link ReadSet}. @type {Map<string, string>} */
	let overlay = new Map()
	/** @type {string | undefined} */
	let snapshot
	/** @type {Promise<unknown>} */
	let tail = Promise.resolve()

	/** @template T @param {() => Promise<T>} work @returns {Promise<T>} */
	const exclusive = (work) => {
		const run = tail.then(work)
		tail = run.catch(() => undefined)
		return run
	}
	/**
	 * A local EVM whose fork reads are answered by `serve`.
	 * @param {(request: {method: string, params: any[]}) => Promise<unknown>} serve
	 */
	const createEngine = (serve) => {
		/** @type {{rpc: (json: string) => any, close: () => void} | undefined} */
		let backend
		let id = 0
		const fetch = async (/** @type {string} */ _url, /** @type {{body: string}} */ { body }) => {
			const request = JSON.parse(body)
			/** @type {Record<string, unknown>} */
			let answer
			try {
				answer = { result: await serve(request) }
			} catch (error) {
				answer = { error: { code: -32000, message: error instanceof Error ? error.message : String(error) } }
			}
			return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...answer }))
		}
		/** @param {string} method @param {unknown[]} [params] */
		const request = async (method, params = []) => {
			if (!backend) throw new Error('The replica is closed')
			const text = backend.rpc(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }))
			const { result, error } = JSON.parse(typeof text === 'string' ? text : await text)
			if (error) throw Object.assign(new Error(error.message), { code: error.code, data: error.data })
			return result
		}
		return {
			request,
			/** Drop all local state and fork from `header`. @param {{number: string}} header */
			async reset(header) {
				const fork = { url: 'http://replica.invalid/', blockNumber: Number(header.number) }
				if (backend)
					await request('anvil_reset', [{ forking: { jsonRpcUrl: fork.url, blockNumber: fork.blockNumber } }])
				else
					backend = await createBackend({
						chainId,
						fork,
						fetch,
						...(wasm === undefined ? {} : { wasm }),
						...(hardfork === undefined ? {} : { hardfork }),
					})
			},
			close() {
				backend?.close()
				backend = undefined
			},
		}
	}
	/** @param {string} method @param {unknown[]} [params] */
	const local = async (method, params) => {
		if (!engine) throw new Error('The replica is closed')
		return engine.request(method, params)
	}
	const pendingTimestamp = () => Number(mirror.state.header.timestamp) + blockTime

	/** @param {any} trace prestateTracer diff output @param {Map<string, string>} target */
	const recordWrites = ({ pre, post }, target) => {
		for (const address of new Set([...Object.keys(pre), ...Object.keys(post)])) {
			const before = pre[address] ?? {}
			const after = post[address] ?? {}
			const key = address.toLowerCase()
			// The tracer omits a slot cleared to zero from `post`.
			for (const slot of Object.keys(before.storage ?? {})) target.set(`${key}:${word(slot)}`, ZERO_WORD)
			for (const [slot, value] of Object.entries(after.storage ?? {}))
				target.set(`${key}:${word(slot)}`, word(/** @type {string} */ (value)))
			if (after.balance !== undefined) target.set(`${key}:balance`, BigInt(after.balance).toString())
			if (after.code !== undefined) target.set(`${key}:code`, after.code)
		}
	}

	/** Execute `pending` on the mirrored block. @param {PendingTransaction[]} pending @returns {Promise<Prediction[]>} */
	const execute = async (pending) => {
		if (snapshot !== undefined && (await local('evm_revert', [snapshot])) !== true)
			throw new Error('The replica could not return to its base block')
		snapshot = await local('evm_snapshot')
		overlay = new Map()
		if (pending.length === 0) return []
		const hashes = []
		const baseFee = nextBaseFee(mirror.state.header)
		for (const { maxFeePerGas, maxPriorityFeePerGas, ...transaction } of pending) {
			// @evmts/zevm 0.2.0 rejects EIP-1559 fields on eth_sendTransaction, so send the effective price.
			const offered = baseFee + BigInt(maxPriorityFeePerGas)
			const gasPrice = offered < BigInt(maxFeePerGas) ? offered : BigInt(maxFeePerGas)
			hashes.push(await local('eth_sendTransaction', [{ ...transaction, gasPrice: hex(gasPrice) }]))
		}
		await local('evm_setNextBlockTimestamp', [pendingTimestamp()])
		await local('evm_mine')
		/** @type {Prediction[]} */
		const predictions = []
		for (const hash of hashes) {
			const receipt = await local('eth_getTransactionReceipt', [hash])
			if (receipt === null) {
				predictions.push({ status: 'blocked', logs: [], gasUsed: 0n })
				continue
			}
			recordWrites(
				await local('debug_traceTransaction', [hash, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }]),
				overlay,
			)
			const success = receipt.status === '0x1'
			const logs = receipt.logs.map((/** @type {any} */ { address, topics, data }) => ({ address, topics, data }))
			const revertData = success
				? undefined
				: ((await local('debug_traceTransaction', [hash, { tracer: 'callTracer' }])).output ?? '0x')
			predictions.push({
				status: success ? 'success' : 'reverted',
				logs,
				gasUsed: BigInt(receipt.gasUsed),
				...(revertData === undefined ? {} : { revertData }),
			})
		}
		return predictions
	}

	/** @param {{to: string, data?: string, from?: string}} call @returns {Promise<CallOutcome>} */
	const evaluate = async (call) => {
		try {
			return { ok: true, data: await local('eth_call', [{ from: ZERO, ...call }, 'latest']) }
		} catch (cause) {
			const error = /** @type {Error & {code?: number, data?: unknown}} */ (cause)
			if (error.code !== 3 && !/revert/i.test(error.message)) throw error
			return { ok: false, data: typeof error.data === 'string' ? error.data : '0x', message: error.message }
		}
	}

	/** @type {import('./createMirror.js').MirrorState | undefined} */
	let scouted
	/** @type {Promise<unknown>} */
	let scouting = Promise.resolve()
	/** @type {ReturnType<typeof createEngine> | undefined} */
	let scoutEngine
	/**
	 * Dry-run calls on a second EVM that guesses unknown storage, downloading every key it touches into `into`.
	 * A guess can hide a branch. The next round runs on real values, and anything still missed is fetched on use.
	 * @param {any[]} calls @param {import('./createMirror.js').MirrorState} into @param {Map<string, string>} writes
	 */
	const scout = (calls, into, writes) => {
		/** @type {Record<string, {stateDiff?: Record<string, string>, balance?: string}>} */
		const overrides = {}
		for (const [key, value] of writes) {
			const [address = '', field = ''] = key.split(':')
			const account = (overrides[address] ??= {})
			if (field === 'balance') account.balance = hex(BigInt(value))
			else if (field !== 'code') (account.stateDiff ??= {})[field] = value
		}
		const run = scouting.then(async () => {
			scoutEngine ??= createEngine((request) => mirror.guess(/** @type {any} */ (scouted), request))
			scouted = into
			// Entry points first, together: the dry run below has to wait for any code it does not have.
			await mirror.load(
				into,
				new Map(
					calls.flatMap(({ to, from = ZERO }) => [to, from].map((address) => [address.toLowerCase(), new Set()])),
				),
			)
			await scoutEngine.reset(into.header)
			for (const call of calls)
				await scoutEngine.request('eth_call', [{ from: ZERO, ...call }, 'latest', overrides]).catch(() => undefined)
		})
		scouting = run.catch(() => undefined)
		return run
	}
	const expect = (/** @type {any} */ call) => {
		const { state } = mirror
		mirror.onMiss(() => scout([call], state, overlay))
	}

	/** @type {Map<string, boolean>} */
	const blockContextByCode = new Map()
	/** @param {string} address */
	const observesBlock = async (address) => {
		const code = await local('eth_getCode', [address, 'latest'])
		let result = blockContextByCode.get(code)
		if (result === undefined) blockContextByCode.set(code, (result = classifyCode(code).observesBlock))
		return result
	}
	/** The value a dependency currently has, with pending writes applied. @param {string} key */
	const effective = (key) => {
		const written = overlay.get(key)
		if (written !== undefined) return written
		const [address = '', field = ''] = key.split(':')
		const account = mirror.state.accounts.get(address)
		if (field === 'balance') return account && BigInt(account.balance).toString()
		if (field === 'code') return account?.codeHash
		return account?.slots.get(field)
	}

	return {
		mirror,
		effective,
		/** Whether a pending transaction wrote this dependency. @param {string} key */
		isSpeculative: (key) => overlay.has(key),
		rebase: (
			/** @type {import('./createMirror.js').MirrorState} */ state,
			/** @type {() => PendingTransaction[]} */ pending,
		) =>
			exclusive(async () => {
				mirror.commit(state)
				engine ??= createEngine((request) => mirror.serve(request))
				await engine.reset(state.header)
				await local('evm_setAutomine', [false])
				await local('anvil_autoImpersonateAccount', [true])
				// The engine's own price floor is not the upstream chain's.
				await local('anvil_setMinGasPrice', ['0x0'])
				// Nobody knows the next proposer. A fixed one avoids downloading a new account every block.
				await local('anvil_setCoinbase', [ZERO])
				snapshot = undefined
				return execute(pending())
			}),
		/** @param {() => PendingTransaction[]} pending */
		replay: (pending) => exclusive(() => execute(pending())),
		/** @param {{to: string, data?: string, from?: string}} call */
		call: (call) =>
			exclusive(() => {
				expect(call)
				return evaluate(call)
			}),
		/** Evaluate a call and the state it depends on. @param {{to: string, data?: string, from?: string}} call */
		trackedCall: (call) =>
			exclusive(async () => {
				expect(call)
				const outcome = await evaluate(call)
				const { accessList } = await local('eth_createAccessList', [{ from: ZERO, ...call }, 'latest'])
				const accounts = new Set([call.to.toLowerCase()])
				const keys = []
				for (const { address, storageKeys } of accessList) {
					accounts.add(address.toLowerCase())
					for (const slot of storageKeys) keys.push(`${address.toLowerCase()}:${word(slot)}`)
				}
				let volatile = false
				for (const address of accounts) {
					keys.push(`${address}:balance`, `${address}:code`)
					volatile ||= await observesBlock(address)
				}
				// Capture values under the lock: they must belong to the state that produced the outcome.
				const values = new Map(keys.map((key) => [key, effective(key)]))
				return { outcome, reads: { accounts, volatile, values } }
			}),
		/** @param {Record<string, unknown>} transaction */
		estimateGas: (transaction) =>
			exclusive(async () => {
				expect(transaction)
				return BigInt(await local('eth_estimateGas', [transaction, 'latest']))
			}),
		/** Download everything `calls` load into a block that is not committed yet. @param {any[]} calls @param {import('./createMirror.js').MirrorState} into */
		warm: async (calls, into) => {
			await scout(calls, into, new Map())
			await mirror.settled(into)
		},
		close: () =>
			exclusive(async () => {
				await scouting
				engine?.close()
				scoutEngine?.close()
				engine = undefined
			}),
	}
}
