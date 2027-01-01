// A drop-in `ZevmBackend` for `createZevmEngine({ backend })` that makes a cold
// fork cost a few network rounds instead of one round trip per state key.
//
// The ZEVM engine stays the only authority. This layer sits on the engine's fetch
// seam: it predicts the keys, loads them in one batch, and answers the engine's
// own requests from that batch. A wrong prediction wastes a read; it cannot change
// a result, because the engine still asks for every key it actually needs.
import { hexToBytes, Program, scout } from './scout.mjs'

const READ_CALLS = new Set(['eth_call', 'eth_estimateGas', 'eth_createAccessList', 'debug_traceCall'])
// Methods that cannot change local state. Everything else marks the fork as locally modified.
const PURE_METHODS =
	/^(eth_(get|call|estimateGas|createAccessList|chainId|blockNumber|accounts|gasPrice|feeHistory|max|blob|syncing|simulate)|net_|web3_|debug_trace|rpc_)/
const RETARGET = new Set(['anvil_reset', 'hardhat_reset', 'zevm_reset', 'anvil_setRpcUrl', 'zevm_setRpcUrl'])
const ZERO = '0x0000000000000000000000000000000000000000'

const big = (x) => (x === undefined || x === null ? undefined : BigInt(x))
const rawKey = (method, params) => `${method}${JSON.stringify(params)}`

/**
 * @param {{
 *   connect: (fetch: typeof globalThis.fetch) => Promise<{ rpc: (json: string) => any, close: () => any }>,
 *   fork: { url: string, blockNumber: number },
 *   chainId?: number,
 *   fetch?: typeof globalThis.fetch,
 *   strategy?: 'hybrid' | 'speculate' | 'accessList',
 *   warm?: Array<{ kind: string, address: string, slot?: string }>,
 *   maxBatch?: number, maxKeysPerProof?: number, maxConcurrent?: number, maxRounds?: number,
 *   scoutOptions?: object,
 * }} options `connect` builds the engine around the supplied `fetch`.
 */
export async function createSpeculativeForkBackend(options) {
	const { connect, fork, chainId = 1, strategy = 'hybrid', warm = [], scoutOptions = {} } = options
	const { maxBatch = 100, maxKeysPerProof = 128, maxConcurrent = 8, maxRounds = 64 } = options
	const send = options.fetch ?? ((...args) => globalThis.fetch(...args))
	if (!Number.isSafeInteger(fork?.blockNumber) || fork.blockNumber < 0)
		throw new TypeError('fork.blockNumber must be pinned: predictions are only valid for one block')
	const tag = `0x${fork.blockNumber.toString(16)}`

	const accounts = new Map()
	const slots = new Map()
	const programs = new Map()
	const raw = new Map()
	const fetched = new Set()
	const used = new Set()
	const local = new Map()
	const stats = { http: 0, rounds: 0, scoutMs: 0, scoutSteps: 0, unpredicted: 0, predicted: 0, retries: 0 }
	const lifecycle = new AbortController()
	let mode = 'direct'
	let missed
	let dirty = false
	let enabled = true
	let batching = true
	let proofs = true
	let nextId = 1

	// ---- upstream -------------------------------------------------------------
	const post = async (payload) => {
		for (let attempt = 0; ; attempt++) {
			stats.http++
			let failure
			try {
				const response = await send(fork.url, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(payload),
					signal: AbortSignal.any([lifecycle.signal, AbortSignal.timeout(30_000)]),
				})
				if (response.ok) return await response.json()
				failure = Object.assign(new Error(`upstream HTTP ${response.status}`), { status: response.status })
			} catch (error) {
				failure = error
			}
			const permanent = failure.status >= 400 && failure.status < 500 && failure.status !== 429
			if (permanent || attempt >= 2 || lifecycle.signal.aborted) throw failure
			stats.retries++
			await new Promise((r) => setTimeout(r, 25 << attempt))
		}
	}
	const asCall = ({ method, params }) => ({ jsonrpc: '2.0', id: nextId++, method, params })

	/** Resolve calls in as few round trips as the upstream allows. A failed item resolves to an error object. */
	const load = async (calls) => {
		if (calls.length === 0) return []
		const single = async (call) => {
			try {
				return await post(asCall(call))
			} catch (error) {
				return { error: { code: -32000, message: String(error?.message ?? error) } }
			}
		}
		const singles = async (list) => {
			const out = new Array(list.length)
			let at = 0
			const worker = async () => {
				while (at < list.length) {
					const i = at++
					out[i] = await single(list[i])
				}
			}
			await Promise.all(Array.from({ length: Math.min(maxConcurrent, list.length) }, worker))
			return out
		}
		if (calls.length === 1 || !batching) return singles(calls)
		const chunks = []
		for (let i = 0; i < calls.length; i += maxBatch) chunks.push(calls.slice(i, i + maxBatch))
		const answers = await Promise.all(
			chunks.map(async (chunk) => {
				const payload = chunk.map(asCall)
				let reply
				try {
					reply = await post(payload)
				} catch (error) {
					if (!(error?.status >= 400 && error.status < 500 && error.status !== 429))
						return chunk.map(() => ({ error: { code: -32000, message: String(error) } }))
				}
				if (!Array.isArray(reply)) return undefined
				const byId = new Map(reply.map((r) => [r.id, r]))
				return payload.map((c) => byId.get(c.id) ?? { error: { code: -32000, message: 'missing batch item' } })
			}),
		)
		if (answers.includes(undefined)) {
			batching = false
			return singles(calls)
		}
		return answers.flat()
	}

	// ---- cache ----------------------------------------------------------------
	const storeProof = (address, keys, proof) => {
		const { storageProof = [], ...account } = proof
		accounts.set(address, account)
		keys.forEach((slot, i) => {
			if (storageProof[i]) slots.set(`${address}:${slot}`, storageProof[i])
		})
	}
	const has = ({ kind, address, slot }) =>
		kind === 'code'
			? programs.has(address)
			: kind === 'storage'
				? slots.has(`${address}:${slot}`)
				: accounts.has(address)

	const headerCall = { method: 'eth_getBlockByNumber', params: [tag, false] }
	let listing = true
	/** Load every key that is not cached yet. `list` also asks the upstream which keys `tx` touches. */
	const loadKeys = async (keys, list) => {
		const wanted = new Map()
		const calls = []
		const accept = []
		const ask = (method, params, apply) => {
			calls.push({ method, params })
			accept.push(apply)
		}
		if (!raw.has(rawKey(headerCall.method, headerCall.params)))
			ask(headerCall.method, headerCall.params, (r) => raw.set(rawKey(headerCall.method, headerCall.params), r))
		for (const key of keys) {
			if (has(key)) continue
			fetched.add(`${key.kind}:${key.address}:${key.slot ?? ''}`)
			if (key.kind === 'code') {
				ask('eth_getCode', [key.address, tag], (code) =>
					programs.set(key.address, { code, program: new Program(hexToBytes(code)) }),
				)
				continue
			}
			if (!wanted.has(key.address)) wanted.set(key.address, [])
			if (key.kind === 'storage') wanted.get(key.address).push(key.slot)
		}
		if (proofs)
			for (const [address, list] of wanted)
				for (let i = 0; i === 0 || i < list.length; i += maxKeysPerProof) {
					const part = list.slice(i, i + maxKeysPerProof)
					ask('eth_getProof', [address, part, tag], (proof) => storeProof(address, part, proof))
				}
		else
			for (const [address, list] of wanted) {
				const account = {}
				const field = (method, name) =>
					ask(method, [address, tag], (value) => {
						raw.set(rawKey(method, [address, tag]), value)
						account[name] = value
						if (account.balance !== undefined && account.nonce !== undefined) accounts.set(address, account)
					})
				if (!accounts.has(address)) {
					field('eth_getBalance', 'balance')
					field('eth_getTransactionCount', 'nonce')
				}
				for (const slot of list)
					ask('eth_getStorageAt', [address, slot, tag], (value) => {
						raw.set(rawKey('eth_getStorageAt', [address, slot, tag]), value)
						slots.set(`${address}:${slot}`, { key: slot, value, proof: [] })
					})
			}
		let listed = []
		if (list && listing)
			ask('eth_createAccessList', [list, tag], ({ accessList = [] }) => {
				listed = accessList.flatMap(({ address, storageKeys }) => {
					const at = address.toLowerCase()
					return [{ kind: 'code', address: at }, ...storageKeys.map((slot) => ({ kind: 'storage', address: at, slot }))]
				})
			})
		if (calls.length === 0) return listed
		stats.rounds++
		const replies = await load(calls)
		let noProof = false
		replies.forEach((reply, i) => {
			if (reply.error) {
				if (reply.error.code !== -32601) return
				if (calls[i].method === 'eth_getProof') noProof = true
				if (calls[i].method === 'eth_createAccessList') listing = false
			} else if (reply.result !== undefined && reply.result !== null) accept[i](reply.result)
		})
		if (noProof && proofs) {
			proofs = false
			await loadKeys(keys)
		}
		return listed
	}

	// ---- engine-facing fetch --------------------------------------------------
	const reply = (id, result) => new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { status: 200 })

	const answer = ({ method, params }) => {
		if (method === 'eth_getProof' && params[2] === tag) {
			const address = params[0].toLowerCase()
			const account = accounts.get(address)
			const entries = params[1].map((slot) => slots.get(`${address}:${slot}`))
			if (!proofs || !account || entries.includes(undefined)) return undefined
			for (const slot of params[1]) used.add(`storage:${address}:${slot}`)
			if (params[1].length === 0) used.add(`account:${address}:`)
			return { ...account, storageProof: entries }
		}
		if (method === 'eth_getCode' && params[1] === tag) {
			const address = params[0].toLowerCase()
			if (programs.has(address)) used.add(`code:${address}:`)
			return programs.get(address)?.code
		}
		return raw.get(rawKey(method, params))
	}

	const serve = async (_url, init) => {
		const call = JSON.parse(init.body)
		if (!enabled) return send(_url, init)
		if (!proofs && call.method === 'eth_getProof')
			return new Response(
				JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: -32601, message: 'method not found' } }),
			)
		const hit = answer(call)
		if (hit !== undefined) return reply(call.id, hit)
		if (mode === 'probe') {
			missed ??= call
			throw new Error('state not loaded')
		}
		stats.unpredicted++
		// Load it through the cache so later predictions can build on it.
		const [address, second] = call.params
		if (call.method === 'eth_getCode') await loadKeys([{ kind: 'code', address: address.toLowerCase() }])
		else if (call.method === 'eth_getProof') {
			const keys = second.map((slot) => ({ kind: 'storage', address: address.toLowerCase(), slot }))
			await loadKeys(keys.length ? keys : [{ kind: 'account', address: address.toLowerCase() }])
		}
		const late = answer(call)
		if (late !== undefined) return reply(call.id, late)
		if (!proofs && call.method === 'eth_getProof') return serve(_url, init)
		return Response.json({ ...(await post(call)), id: call.id })
	}

	// Load the header (and a recorded profile, when given) while the engine starts.
	const started = loadKeys(warm).catch(() => {})
	const engine = await connect(serve)

	// ---- local state ----------------------------------------------------------
	/** Ask the engine for a value without letting it reach the network. */
	const probe = async (request) => {
		mode = 'probe'
		missed = undefined
		try {
			const text = await engine.rpc(typeof request === 'string' ? request : JSON.stringify(asCall(request)))
			return { text, missed }
		} finally {
			mode = 'direct'
		}
	}
	const cached = (kind, address, slot) => {
		if (kind === 'storage') return big(slots.get(`${address}:${slot}`)?.value)
		if (kind === 'code') return programs.get(address)?.program
		const account = accounts.get(address)
		return kind === 'balance' ? big(account?.balance) : big(account?.codeHash)
	}
	/** After a local write, the engine's overlay decides; the upstream value may be stale. */
	const overlay = async (kind, address, slot) => {
		const call =
			kind === 'storage'
				? { method: 'eth_getStorageAt', params: [address, slot, 'latest'] }
				: kind === 'balance'
					? { method: 'eth_getBalance', params: [address, 'latest'] }
					: { method: 'eth_getCode', params: [address, 'latest'] }
		const { text, missed: absent } = await probe(call)
		if (absent) return undefined
		const { result } = JSON.parse(text)
		if (result === undefined) return undefined
		return kind === 'code' ? new Program(hexToBytes(result)) : BigInt(result)
	}
	const reader = (overrides) => (kind, address, slot) => {
		const over = overrides?.[address]
		if (over) {
			if (kind === 'code' && over.code) return new Program(hexToBytes(over.code))
			if (kind === 'balance' && over.balance) return BigInt(over.balance)
			if (kind === 'storage' && over.slots.has(slot)) return over.slots.get(slot)
			if (kind === 'storage' && over.replaced) return 0n
		}
		if (!dirty) return cached(kind, address, slot)
		if (kind === 'codeHash') return undefined
		const key = `${kind}:${address}:${slot ?? ''}`
		if (local.has(key)) return local.get(key)
		return overlay(kind, address, slot).then((value) => {
			if (value !== undefined) local.set(key, value)
			return value
		})
	}
	const normalizeOverrides = (input) =>
		input &&
		Object.fromEntries(
			Object.entries(input).map(([address, o]) => [
				address.toLowerCase(),
				{
					...o,
					replaced: o.state !== undefined,
					slots: new Map(
						Object.entries(o.state ?? o.stateDiff ?? {}).map(([k, v]) => [
							`0x${BigInt(k).toString(16).padStart(64, '0')}`,
							BigInt(v),
						]),
					),
				},
			]),
		)

	// ---- prediction -----------------------------------------------------------
	const firstKeys = (tx, engineMiss) => {
		const keys = [{ kind: 'account', address: (tx.from ?? ZERO).toLowerCase() }]
		if (tx.to && big(tx.value)) keys.push({ kind: 'account', address: tx.to.toLowerCase() })
		if (engineMiss?.method === 'eth_getProof' && engineMiss.params[1].length === 0)
			keys.push({ kind: 'account', address: engineMiss.params[0].toLowerCase() })
		return keys
	}
	const speculate = async (tx, overrides, engineMiss) => {
		const read = reader(normalizeOverrides(overrides))
		let extra = firstKeys(tx, engineMiss)
		let previous = ''
		let loops = 1
		// The upstream knows nothing about local writes, but most of its list still applies.
		let list = strategy === 'hybrid' ? tx : undefined
		for (let round = 0; round < maxRounds; round++) {
			const header = raw.get(rawKey(headerCall.method, headerCall.params))
			const begun = performance.now()
			const plan = await scout({
				from: BigInt(tx.from ?? ZERO),
				to: tx.to ? BigInt(tx.to) : undefined,
				value: BigInt(tx.value ?? 0),
				data: hexToBytes(tx.data ?? tx.input ?? '0x'),
				read,
				block: {
					chainId: BigInt(chainId),
					number: big(header?.number),
					timestamp: big(header?.timestamp),
					coinbase: big(header?.miner),
					gasLimit: big(header?.gasLimit),
					baseFee: big(header?.baseFeePerGas),
					prevrandao: big(header?.mixHash),
				},
				maxUnknownLoops: loops,
				...scoutOptions,
			})
			// Guess twice as far each round: log(n) rounds for a loop of n, at most about n wasted.
			if (plan.limited) loops = Math.min(loops * 2, 64)
			stats.scoutMs += performance.now() - begun
			stats.scoutSteps += plan.steps
			const keys = [...plan.misses.values()].concat(extra).filter((k) => !has(k))
			extra = []
			const signature = keys.map((k) => `${k.kind}${k.address}${k.slot ?? ''}`).join()
			// Nothing new, or the upstream refused these keys: the engine takes over.
			if (keys.length === 0 || signature === previous) return
			previous = signature
			stats.predicted += keys.length
			extra = await loadKeys(keys, list)
			list = undefined
		}
	}
	/** The strongest improvement available without a new execution model: let the upstream list the keys. */
	const fromAccessList = async (tx) => {
		const keys = firstKeys(tx)
		if (tx.to) keys.push({ kind: 'code', address: tx.to.toLowerCase() })
		const listed = await loadKeys(keys, tx)
		stats.predicted += keys.length + listed.length
		await loadKeys(listed)
	}

	const dispatch = async (json) => {
		let request
		try {
			request = JSON.parse(json)
		} catch {
			return engine.rpc(json)
		}
		const method = request?.method
		const writes = Array.isArray(request)
			? request.some((r) => !PURE_METHODS.test(r?.method))
			: !PURE_METHODS.test(method)
		const forget = () => {
			if (!writes) return
			dirty = true
			local.clear()
		}
		const retargets = (Array.isArray(request) ? request : [request]).some((r) => RETARGET.has(r?.method))
		if (retargets) enabled = false
		const tx = request?.params?.[0]
		const reads = READ_CALLS.has(method)
		if (!enabled || !(reads || method === 'eth_sendTransaction') || !tx || typeof tx !== 'object') {
			try {
				return await engine.rpc(json)
			} finally {
				forget()
			}
		}
		// Fast path: when everything is already loaded, a read costs exactly one engine call.
		const attempt = await probe(reads ? json : { method: 'eth_call', params: [tx, 'latest'] })
		if (reads && !attempt.missed) return attempt.text
		if (attempt.missed) {
			await started
			try {
				if (strategy === 'accessList') await fromAccessList(tx)
				else await speculate(tx, reads ? request.params[2] : undefined, attempt.missed)
			} catch (error) {
				// Prediction is optional. The engine loads whatever is still absent.
				stats.lastPredictionError = String(error?.message ?? error)
			}
		}
		try {
			return await engine.rpc(json)
		} finally {
			forget()
		}
	}

	let tail = Promise.resolve()
	return {
		rpc(json) {
			const run = tail.then(() => dispatch(json))
			tail = run.catch(() => undefined)
			return run
		},
		async close() {
			lifecycle.abort(new Error('backend is closed'))
			await engine.close()
		},
		/** Keys the engine really read. Pass as `warm` to load them all in the first round trip next time. */
		profile: () =>
			[...used].map((key) => {
				const [kind, address, slot] = key.split(':')
				return slot ? { kind, address, slot } : { kind, address }
			}),
		stats: () => ({
			...stats,
			fetchedKeys: fetched.size,
			usedKeys: used.size,
			wastedKeys: [...fetched].filter((k) => !used.has(k)).length,
		}),
	}
}
