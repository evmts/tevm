import { randomUUID } from 'node:crypto'
import { createMemoryClient } from '@tevm/memory-client'
import { createPublicClient, http } from 'viem'
import { base, mainnet, optimism } from 'viem/chains'
import { validateForkUrl } from './validateForkUrl.js'

const chainByName = { mainnet, optimism, base }
const MAX_DATE_MS = 8.64e15
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * @typedef {{client: import('@tevm/memory-client').MemoryClient, expiresAt: number, inFlight: number, closing: boolean, tail: Promise<void>}} SessionEntry
 * @typedef {{idleTtlMs?: number, maximumSessions?: number, now?: () => number, allowPrivateForkUrls?: boolean, allowedForkHosts?: readonly string[]}} SessionManagerOptions
 */

/**
 * Builds a forked memory client, discovering the chain id from the RPC when the chain is `auto`.
 *
 * @param {{url: string, blockNumber?: string, chain?: 'auto' | 'mainnet' | 'optimism' | 'base'}} input - Fork target.
 * @param {{allowPrivateForkUrls: boolean, allowedForkHosts?: ReadonlySet<string>}} policy - Host policy.
 * @returns {Promise<import('@tevm/memory-client').MemoryClient>} An unready forked client.
 */
const createForkClient = async (input, policy) => {
	validateForkUrl(input.url, policy)
	/** @type {number | undefined} */
	let blockNumber
	if (input.blockNumber !== undefined) {
		const parsedBlock = BigInt(input.blockNumber)
		if (parsedBlock < 0n || parsedBlock > MAX_SAFE_BIGINT) {
			throw new RangeError(`blockNumber must be between 0 and ${Number.MAX_SAFE_INTEGER}`)
		}
		blockNumber = Number(parsedBlock)
	}
	const common = input.chain && input.chain !== 'auto' ? chainByName[input.chain] : undefined
	const chainId =
		common?.id ??
		(await createPublicClient({ transport: http(input.url, { retryCount: 0, timeout: 10000 }) }).getChainId())
	return createMemoryClient({
		...(common ? { common } : { chainId }),
		fork: { url: input.url, ...(blockNumber !== undefined ? { blockNumber } : {}) },
		mining: { auto: false },
	})
}

/**
 * Creates a client, waits until it is ready, and reads its chain id and head. Closes it on failure.
 *
 * @param {() => import('@tevm/memory-client').MemoryClient | Promise<import('@tevm/memory-client').MemoryClient>} create - Client factory.
 * @param {() => boolean} isLive - False once the manager closed every session.
 * @returns {Promise<{client: import('@tevm/memory-client').MemoryClient, chainId: number, blockNumber: bigint}>} The ready client.
 */
const openClient = async (create, isLive) => {
	let client
	try {
		if (!isLive()) throw new Error('Session closed during creation')
		client = await create()
		await client.tevmReady()
		const chainId = await client.getChainId()
		const blockNumber = await client.getBlockNumber()
		if (!isLive()) throw new Error('Session closed during creation')
		return { client, chainId, blockNumber }
	} catch (error) {
		await client?.tevmClose().catch(() => {})
		throw error
	}
}

/**
 * Removes and closes idle sessions whose lifetime has ended and that have no in-flight tool work.
 *
 * @param {Map<string, SessionEntry>} sessions - Live sessions.
 * @param {number} currentTime - Current time in milliseconds.
 */
const pruneExpired = (sessions, currentTime) => {
	for (const [handle, session] of sessions) {
		if (!session.closing && session.inFlight === 0 && session.expiresAt <= currentTime) {
			session.closing = true
			sessions.delete(handle)
			void session.client.tevmClose().catch(() => {})
		}
	}
}

/**
 * Validates manager numeric options up front so capacity and expiration invariants always hold.
 *
 * @param {SessionManagerOptions} options - Manager options.
 */
const resolveManagerConfig = (options) => {
	const idleTtlMs = options.idleTtlMs ?? 30 * 60 * 1000
	const maximumSessions = options.maximumSessions ?? 32
	if (typeof idleTtlMs !== 'number' || !Number.isFinite(idleTtlMs) || idleTtlMs <= 0) {
		throw new RangeError('idleTtlMs must be a positive finite number')
	}
	if (typeof maximumSessions !== 'number' || !Number.isSafeInteger(maximumSessions) || maximumSessions < 1) {
		throw new RangeError('maximumSessions must be a positive safe integer')
	}
	const allowedForkHosts = options.allowedForkHosts
		? new Set(options.allowedForkHosts.map((host) => host.replace(/^\[|\]$/g, '').toLowerCase()))
		: undefined
	return {
		idleTtlMs,
		maximumSessions,
		now: options.now ?? Date.now,
		forkPolicy: {
			allowPrivateForkUrls: options.allowPrivateForkUrls ?? true,
			...(allowedForkHosts ? { allowedForkHosts } : {}),
		},
	}
}

/**
 * Enqueues `work` exclusively on a session entry while pinning it against idle eviction.
 *
 * @template T
 * @param {SessionEntry} session
 * @param {() => number} now
 * @param {number} idleTtlMs
 * @param {(client: import('@tevm/memory-client').MemoryClient) => Promise<T>} work
 * @returns {Promise<T>}
 */
const runOnSession = (session, now, idleTtlMs, work) => {
	session.inFlight++
	session.expiresAt = now() + idleTtlMs
	const run = session.tail.then(async () => {
		try {
			return await work(session.client)
		} finally {
			session.inFlight--
			session.expiresAt = now() + idleTtlMs
		}
	})
	session.tail = run.then(
		() => undefined,
		() => undefined,
	)
	return run
}

/**
 * Creates an isolated Tevm session manager with idle expiration and per-session serialization.
 *
 * Set `idleTtlMs` (default 30 minutes), `maximumSessions` (default 32) or a custom `now` clock.
 * Configure fork hosts with `allowedForkHosts` and `allowPrivateForkUrls`.
 * Expiry timestamps beyond the JavaScript Date range are reported as the last valid ISO date.
 *
 * @param {SessionManagerOptions} [options] - Session limits and fork URL policy.
 * @returns {{
 *   createLocal: () => Promise<{handle: string, chainId: number, blockNumber: bigint, expiresAt: string}>,
 *   createFork: (input: {url: string, blockNumber?: string, chain?: 'auto' | 'mainnet' | 'optimism' | 'base'}) => Promise<{handle: string, chainId: number, blockNumber: bigint, expiresAt: string}>,
 *   get: (handle: string) => import('@tevm/memory-client').MemoryClient,
 *   withSession: <T>(handle: string, work: (client: import('@tevm/memory-client').MemoryClient) => Promise<T>) => Promise<T>,
 *   close: (handle: string) => Promise<boolean>,
 *   closeAll: () => Promise<void>,
 *   size: () => number
 * }} A manager whose handles serialize exclusive tool calls and expire after the configured idle lifetime.
 *
 * @example
 * ```js
 * import { createSessionManager } from '@tevm/mcp'
 *
 * const sessions = createSessionManager()
 * const { handle } = await sessions.createLocal()
 * const blockNumber = await sessions.withSession(handle, (client) => client.getBlockNumber())
 * console.log(blockNumber)
 * ```
 */
export const createSessionManager = (options = {}) => {
	const { idleTtlMs, maximumSessions, now, forkPolicy } = resolveManagerConfig(options)
	/** @type {Map<string, SessionEntry>} */
	const sessions = new Map()
	/** @type {Set<Promise<unknown>>} */
	const pending = new Set()
	let generation = 0
	const prune = () => pruneExpired(sessions, now())
	/** @param {string} handle */
	const requireSession = (handle) => {
		prune()
		const session = sessions.get(handle)
		if (!session || session.closing) throw new Error(`Unknown or expired session handle: ${handle}`)
		return session
	}
	/** @param {() => import('@tevm/memory-client').MemoryClient | Promise<import('@tevm/memory-client').MemoryClient>} create */
	const add = async (create) => {
		prune()
		const startedIn = generation
		if (sessions.size + pending.size >= maximumSessions) {
			throw new Error(`Session limit reached (${maximumSessions}). Close an existing session before creating another.`)
		}
		const starting = Promise.resolve().then(async () => {
			try {
				const { client, chainId, blockNumber } = await openClient(create, () => generation === startedIn)
				try {
					if (generation !== startedIn) throw new Error('Session closed during creation')
					const expiresAt = now() + idleTtlMs
					const expiresIso = new Date(Math.min(expiresAt, MAX_DATE_MS)).toISOString()
					const handle = randomUUID()
					sessions.set(handle, { client, expiresAt, inFlight: 0, closing: false, tail: Promise.resolve() })
					return { handle, chainId, blockNumber, expiresAt: expiresIso }
				} catch (error) {
					await client.tevmClose().catch(() => {})
					throw error
				}
			} finally {
				pending.delete(starting)
			}
		})
		pending.add(starting)
		return starting
	}
	return {
		createLocal: () => add(() => createMemoryClient({ mining: { auto: false } })),
		createFork: (input) => add(() => createForkClient(input, forkPolicy)),
		get: (handle) => {
			const session = requireSession(handle)
			session.expiresAt = now() + idleTtlMs
			return session.client
		},
		withSession: (handle, work) => runOnSession(requireSession(handle), now, idleTtlMs, work),
		close: async (handle) => {
			const session = sessions.get(handle)
			if (!session || session.closing) return false
			session.closing = true
			sessions.delete(handle)
			await session.tail
			await session.client.tevmClose()
			return true
		},
		closeAll: async () => {
			generation++
			const active = Array.from(sessions.values())
			for (const session of active) session.closing = true
			sessions.clear()
			await Promise.allSettled([
				Promise.allSettled(pending),
				...active.map((session) => session.tail.then(() => session.client.tevmClose())),
			])
		},
		size: () => {
			prune()
			return sessions.size
		},
	}
}
