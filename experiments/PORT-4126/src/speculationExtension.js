import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, toHex } from 'viem'
import { createReplica } from './createReplica.js'

/** A transaction the replica proved would fail. It was never signed or broadcast. */
export class SpeculationError extends Error {
	/** @param {string} message @param {{data?: string, errorName?: string, args?: readonly unknown[]}} [detail] */
	constructor(message, detail = {}) {
		super(message)
		this.name = 'SpeculationError'
		Object.assign(this, detail)
	}
}

const sameLogs = (/** @type {any[]} */ a, /** @type {any[]} */ b) => {
	const canonical = (/** @type {any[]} */ logs) =>
		JSON.stringify(logs.map(({ address, topics, data }) => [address, topics, data])).toLowerCase()
	return canonical(a) === canonical(b)
}
/** @param {any} abi @param {string} data */
const decodeRevert = (abi, data) => {
	try {
		return /** @type {{errorName?: string, args?: readonly unknown[]}} */ (
			decodeErrorResult({ abi: abi ?? [], data: /** @type {any} */ (data) })
		)
	} catch {
		return {}
	}
}

/**
 * Give a viem client a local, pending-aware view of any JSON-RPC chain.
 *
 * - `read` answers from a local EVM with your unmined transactions applied.
 * - `watch` re-runs a read only when a value it actually loaded changed.
 * - `write` predicts the outcome before signing, and accepts transactions that depend on unmined ones.
 *
 * @example
 * import { createWasmBackend } from '@evmts/zevm/browser'
 * const client = createWalletClient({ account, chain, transport: http(url, { batch: true }) })
 *   .extend(speculationExtension({ createBackend: createWasmBackend }))
 * await client.speculation.sync()
 * @param {{createBackend: (options: any) => Promise<any>, wasm?: unknown, hardfork?: string, blockTime?: number,
 *   retainBlocks?: number, priorityFee?: bigint, reorgDepth?: number}} options
 */
export function speculationExtension(options) {
	const { priorityFee = 1_000_000_000n, reorgDepth = 16 } = options
	return (/** @type {any} */ client) => {
		const upstream = (/** @type {string} */ method, /** @type {unknown[]} */ params) =>
			client.request({ method, params })
		/** @type {ReturnType<typeof createReplica> | undefined} */
		let replica
		/** @type {any[]} */
		let pending = []
		/** @type {any[]} */
		let settled = []
		/** @type {Set<any>} */
		const watches = new Set()
		const stats = { evaluations: 0, skipped: 0 }
		/** @type {Promise<unknown>} */
		let syncing = Promise.resolve()
		/** @type {ReturnType<typeof setTimeout> | undefined} */
		let timer
		let lastSync = 0
		/** @type {unknown} */
		let lastError
		let closed = false
		let synced = false

		const ready = () => {
			if (!replica || !synced) throw new Error('Call speculation.sync() first')
			return replica
		}
		/** @param {any} params */
		const toCall = ({ address, to, data, abi, functionName, args, from }) => ({
			to: to ?? address,
			data: data ?? encodeFunctionData({ abi, functionName, args }),
			...(from === undefined ? {} : { from }),
		})
		/** @param {any} params @param {import('./createReplica.js').CallOutcome} outcome */
		const decode = ({ abi, functionName, args }, outcome) => {
			if (!outcome.ok) {
				const { errorName, args: errorArgs } = decodeRevert(abi, outcome.data)
				throw new SpeculationError(errorName ?? outcome.message ?? 'execution reverted', {
					data: outcome.data,
					...(errorName ? { errorName, args: errorArgs } : {}),
				})
			}
			return abi
				? decodeFunctionResult({ abi, functionName, args, data: /** @type {any} */ (outcome.data) })
				: outcome.data
		}

		const isSpeculative = (/** @type {any} */ watch) =>
			[...watch.reads.values.keys()].some((key) => ready().isSpeculative(key))
		/** @param {any} watch */
		const notify = (watch) => {
			const speculative = isSpeculative(watch)
			const identity = `${speculative}${watch.outcome.ok}${watch.outcome.data}`
			if (watch.identity === identity || !watches.has(watch)) return
			watch.identity = identity
			/** @type {any} */
			let update
			try {
				update = { value: decode(watch.params, watch.outcome) }
			} catch (error) {
				update = { error }
			}
			watch.listener({ ...update, speculative, blockNumber: BigInt(ready().mirror.state.header.number) })
		}
		/** @param {any} watch */
		const evaluate = async (watch) => {
			stats.evaluations++
			Object.assign(watch, await ready().trackedCall(watch.call))
		}
		/** @param {boolean} newBlock */
		const refreshWatches = async (newBlock) => {
			for (const watch of watches) {
				let dirty = !watch.reads || (watch.reads.volatile && newBlock)
				if (!dirty)
					for (const [key, value] of watch.reads.values)
						if (ready().effective(key) !== value) {
							dirty = true
							break
						}
				if (dirty) await evaluate(watch)
				else stats.skipped++
				notify(watch)
			}
		}
		/**
		 * Re-execute the pending list and record what each transaction now does.
		 * @param {(select: () => any[]) => Promise<any[]>} execute
		 * @param {() => void} [update] Edits `pending` under the replica lock.
		 */
		const predict = async (execute, update) => {
			/** @type {any[]} */
			let entries = []
			const predictions = await execute(() => {
				update?.()
				entries = [...pending]
				return entries.map((entry) => entry.transaction)
			})
			for (const [index, entry] of entries.entries()) {
				const before = entry.prediction?.status
				entry.prediction = predictions[index]
				if (before !== undefined && before !== entry.prediction.status) entry.onRisk?.(entry.prediction)
			}
		}
		const replay = () => predict((select) => ready().replay(select))
		/** Remove an entry that never reached the network. @param {any} entry */
		const withdraw = async (entry) => {
			pending = pending.filter((candidate) => candidate !== entry)
			await replay()
			await refreshWatches(false)
		}

		/** @param {any[]} [warm] Reads whose state should download with this sync. */
		const syncOnce = async (warm = []) => {
			replica ??= createReplica({
				...options,
				upstream,
				chainId: client.chain?.id ?? Number(await upstream('eth_chainId', [])),
			})
			const { mirror, warm: warmState } = replica
			const previous = synced ? mirror.state.header : undefined
			const height = () => BigInt(header.number)
			const senders = new Set(pending.map((entry) => entry.transaction.from.toLowerCase()))
			if (client.account) senders.add(client.account.address.toLowerCase())
			const broadcast = pending.filter((entry) => entry.hash)
			const receiptOf = (/** @type {any} */ entry) => upstream('eth_getTransactionReceipt', [entry.hash])
			// One tick, so a batching transport makes this one round trip. The header goes first: when the state read
			// reports the same block, everything between them ran on that block too.
			const [header, latest, receipts] = await Promise.all([
				upstream('eth_getBlockByNumber', ['latest', false]),
				mirror.readLatest([...senders]),
				Promise.all(broadcast.map(receiptOf)),
			])
			if (closed) return false
			if (previous?.hash === header.hash && warm.length === 0) {
				lastSync = Date.now()
				return false
			}
			let linear = previous === undefined || previous.hash === header.hash || header.parentHash === previous.hash
			if (!linear && previous && height() > BigInt(previous.number))
				linear = (await upstream('eth_getBlockByNumber', [previous.number, false]))?.hash === previous.hash
			if (!linear) {
				broadcast.push(...settled)
				receipts.push(...(await Promise.all(settled.map(receiptOf))))
			}
			/** @type {import('./createMirror.js').Keys} */
			const extra = new Map([...senders].map((address) => [address, new Set()]))
			const pinned = new Set(senders)
			for (const watch of watches) for (const address of watch.reads?.accounts ?? []) pinned.add(address)
			const state = await mirror.advance(header, latest, linear, extra, pinned, (next) =>
				warm.length > 0 ? warmState(warm.map(toCall), next) : Promise.resolve(),
			)
			// The block may hold a transaction whose hash the wallet has not returned yet, or a lagging node may report a
			// consumed nonce before its receipt. Look once more before calling anything replaced.
			for (const entry of pending) {
				const { from, nonce } = entry.transaction
				if (BigInt(state.accounts.get(from.toLowerCase())?.nonce ?? 0) <= BigInt(nonce)) continue
				if (!entry.hash)
					await Promise.race([
						entry.broadcast?.catch(() => undefined),
						new Promise((resolve) => setTimeout(resolve, 2000)),
					])
				if (!broadcast.includes(entry) && entry.hash) broadcast.push(entry)
				const index = broadcast.indexOf(entry)
				if (index >= 0) receipts[index] ??= await receiptOf(entry)
			}
			if (closed) return false
			/** @type {any[]} */
			const included = []
			/** @type {any[]} */
			const resurrected = []
			broadcast.forEach((entry, index) => {
				const receipt = receipts[index]
				const mined = receipt && BigInt(receipt.blockNumber) <= height()
				if (mined) included.push([entry, receipt])
				else if (settled.includes(entry)) resurrected.push(entry)
			})
			const target = replica
			await predict(
				(select) => target.rebase(state, select),
				() => {
					const mined = new Set(included.map(([entry]) => entry))
					pending = [...pending.filter((entry) => !mined.has(entry)), ...resurrected].filter((entry) => {
						const nonce = BigInt(state.accounts.get(entry.transaction.from.toLowerCase())?.nonce ?? 0)
						if (BigInt(entry.transaction.nonce) >= nonce) return true
						// The nonce was consumed by a transaction we did not send.
						entry.settle({ status: 'replaced', matched: false, predicted: entry.prediction })
						return false
					})
					pending.sort((a, b) => Number(BigInt(a.transaction.nonce) - BigInt(b.transaction.nonce)))
				},
			)
			for (const entry of resurrected) entry.onReorg?.()
			for (const [entry, receipt] of included) {
				const status = receipt.status === '0x1' ? 'success' : 'reverted'
				entry.minedAt = BigInt(receipt.blockNumber)
				entry.settle({
					status,
					receipt,
					predicted: entry.prediction,
					matched: status === entry.prediction.status && sameLogs(receipt.logs, entry.prediction.logs),
				})
			}
			settled = [
				...settled.filter((entry) => !resurrected.includes(entry)),
				...included.map(([entry]) => entry),
			].filter((entry, index, all) => all.indexOf(entry) === index && height() - entry.minedAt <= BigInt(reorgDepth))
			synced = true
			lastSync = Date.now()
			await refreshWatches(true)
			return true
		}
		/** @param {any[]} [warm] */
		const sync = (warm) => {
			const run = syncing.then(async () => {
				try {
					const moved = await syncOnce(warm)
					lastError = undefined
					return moved
				} catch (error) {
					lastError = error
					throw error
				}
			})
			syncing = run.catch(() => undefined)
			return run
		}

		const speculation = {
			sync,
			/** Follow the chain until `close`. @param {number} [interval] */
			follow(interval = client.pollingInterval) {
				const tick = async () => {
					// Poll with a header alone. The full read runs only when there is a block to read.
					const header = await upstream('eth_getBlockByNumber', ['latest', false]).catch(() => undefined)
					if (!synced || header?.hash !== ready().mirror.state.header.hash) await sync().catch(() => undefined)
					if (!closed) timer = setTimeout(tick, interval)
				}
				clearTimeout(timer)
				tick()
			},
			/** Freshness of the view. Reads keep working from this block while upstream is unreachable. */
			status: () => ({
				blockNumber: BigInt(ready().mirror.state.header.number),
				blockHash: ready().mirror.state.header.hash,
				ageMs: Date.now() - lastSync,
				error: lastError,
				pending: pending.map(({ hash, transaction, prediction }) => ({ hash, nonce: transaction.nonce, prediction })),
				...stats,
				misses: ready().mirror.misses,
			}),
			/** @param {any} params */
			read: async (params) => decode(params, await ready().call(toCall(params))),
			/** @param {any} params @param {(update: any) => void} listener */
			async watch(params, listener) {
				const watch = { params, call: toCall(params), listener }
				watches.add(watch)
				await evaluate(watch)
				notify(watch)
				return () => watches.delete(watch)
			},
			/**
			 * Predict, then sign and broadcast. Rejects before signing if the call would fail.
			 * @param {any} params @param {{onRisk?: (prediction: any) => void, onReorg?: () => void}} [observer]
			 * `onRisk` fires when a later block changes the predicted status, `onReorg` when a mined transaction becomes unmined.
			 */
			async write(params, observer = {}) {
				const { mirror, estimateGas } = ready()
				const from = client.account.address
				const { to, data } = toCall(params)
				const value = toHex(params.value ?? 0n)
				/** @type {bigint} */
				let gas
				try {
					gas = ((await estimateGas({ from, to, data, value })) * 6n) / 5n
				} catch (cause) {
					const error = /** @type {Error & {data?: unknown}} */ (cause)
					const revert = typeof error.data === 'string' ? error.data : '0x'
					const { errorName, args } = decodeRevert(params.abi, revert)
					throw new SpeculationError(errorName ?? error.message, {
						data: revert,
						...(errorName ? { errorName, args } : {}),
					})
				}
				const baseFee = BigInt(/** @type {string} */ (mirror.state.header['baseFeePerGas'] ?? '0x0'))
				/** @type {(result: any) => void} */
				let settle = () => {}
				const settlement = new Promise((resolve) => {
					settle = resolve
				})
				// `sync` always tracks the client account. No await between choosing the nonce and claiming it.
				const first = BigInt(mirror.state.accounts.get(from.toLowerCase())?.nonce ?? 0)
				const own = pending
					.filter((entry) => entry.transaction.from === from)
					.map((entry) => BigInt(entry.transaction.nonce))
				const nonce = own.reduce((next, used) => (used >= next ? used + 1n : next), first)
				/** @type {any} */
				const entry = {
					transaction: {
						from,
						to,
						data,
						value,
						gas: toHex(gas),
						nonce: toHex(nonce),
						maxFeePerGas: toHex(baseFee * 2n + priorityFee),
						maxPriorityFeePerGas: toHex(priorityFee),
					},
					settle,
					...observer,
				}
				pending.push(entry)
				try {
					await replay()
				} catch (error) {
					await withdraw(entry)
					throw error
				}
				if (entry.prediction.status !== 'success') {
					await withdraw(entry)
					throw new SpeculationError(`Predicted ${entry.prediction.status}`, { data: entry.prediction.revertData })
				}
				await refreshWatches(false)
				const hash = client
					.sendTransaction({
						to,
						data,
						value: params.value ?? 0n,
						gas,
						nonce: Number(nonce),
						maxFeePerGas: baseFee * 2n + priorityFee,
						maxPriorityFeePerGas: priorityFee,
						type: 'eip1559',
					})
					.then(
						(/** @type {string} */ value) => {
							entry.hash = value
							return value
						},
						async (/** @type {unknown} */ error) => {
							await withdraw(entry)
							entry.settle({ status: 'rejected', matched: false, predicted: entry.prediction })
							throw error
						},
					)
				entry.broadcast = hash
				hash.catch(() => undefined)
				return { prediction: entry.prediction, hash, settled: settlement }
			},
			async close() {
				closed = true
				clearTimeout(timer)
				await syncing
				await replica?.close()
			},
		}
		return { speculation }
	}
}
