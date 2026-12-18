import { randomUUID } from 'node:crypto'
import { base, mainnet, optimism } from '@tevm/common'
import { createMemoryClient } from '@tevm/memory-client'
import { createPublicClient, http } from 'viem'

const chainByName = {
	mainnet,
	optimism,
	base,
}

/**
 * Builds a forked memory client, discovering the chain id from the RPC when the chain is `auto`.
 *
 * @param {{url: string, blockNumber?: string, chain?: 'auto' | 'mainnet' | 'optimism' | 'base'}} input - Fork target.
 * @returns {Promise<import('@tevm/memory-client').MemoryClient>} An unready forked client.
 */
const createForkClient = async (input) => {
	const common = input.chain && input.chain !== 'auto' ? chainByName[input.chain] : undefined
	const chainId =
		common?.id ??
		(await createPublicClient({ transport: http(input.url, { retryCount: 0, timeout: 10000 }) }).getChainId())
	return createMemoryClient({
		...(common ? { common } : { chainId }),
		fork: {
			url: input.url,
			...(input.blockNumber ? { blockNumber: Number(input.blockNumber) } : {}),
		},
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
		await client?.tevmClose()
		throw error
	}
}

/**
 * @typedef {{client: import('@tevm/memory-client').MemoryClient, expiresAt: number, tail?: Promise<void>, closing?: Promise<void>}} Session
 */

/**
 * Queue one complete tool call. Always settle the tail so rejection only affects its caller.
 * @template T
 * @param {Session} session
 * @param {() => Promise<T>} work
 * @param {() => number} nextExpiry
 */
const enqueue = (session, work, nextExpiry) => {
	const result = (session.tail ?? Promise.resolve()).then(work)
	const release = () => {
		if (session.tail !== tail) return
		delete session.tail
		session.expiresAt = nextExpiry()
	}
	const tail = result.then(release, release)
	session.tail = tail
	return result
}

/**
 * Stop accepting tools immediately, keeping the client available to already queued handlers.
 * @param {Map<string, Session>} sessions
 * @param {string} handle
 */
const closeSession = async (sessions, handle) => {
	const session = sessions.get(handle)
	if (!session) return false
	if (session.closing) {
		await session.closing
		return false
	}
	session.closing = (session.tail ?? Promise.resolve()).then(() => session.client.tevmClose())
	try {
		await session.closing
		return true
	} finally {
		sessions.delete(handle)
	}
}

/**
 * Removes and closes sessions whose idle lifetime has ended.
 *
 * @param {Map<string, Session>} sessions - Live sessions.
 * @param {number} currentTime - Current time in milliseconds.
 */
const pruneExpired = (sessions, currentTime) => {
	for (const [handle, session] of sessions) {
		if (!session.tail && !session.closing && session.expiresAt <= currentTime) {
			sessions.delete(handle)
			void session.client.tevmClose().catch(() => {})
		}
	}
}

/**
 * Creates an isolated Tevm session manager with idle expiration.
 *
 * @param {{idleTtlMs?: number, maximumSessions?: number, now?: () => number}} [options] - Session limits.
 * @returns {{
 *   createLocal: () => Promise<{handle: string, chainId: number, blockNumber: bigint, expiresAt: string}>,
 *   createFork: (input: {url: string, blockNumber?: string, chain?: 'auto' | 'mainnet' | 'optimism' | 'base'}) => Promise<{handle: string, chainId: number, blockNumber: bigint, expiresAt: string}>,
 *   get: (handle: string) => import('@tevm/memory-client').MemoryClient,
 *   runExclusive: <T>(handle: string, work: () => Promise<T>) => Promise<T>,
 *   close: (handle: string) => Promise<boolean>,
 *   closeAll: () => Promise<void>,
 *   size: () => number
 * }} A manager whose handles expire after the configured idle lifetime.
 *
 * @example
 * ```js
 * import { createSessionManager } from '@tevm/mcp'
 *
 * const sessions = createSessionManager()
 * const { handle } = await sessions.createLocal()
 * const client = sessions.get(handle)
 * console.log(await client.getBlockNumber())
 * ```
 */
export const createSessionManager = (options = {}) => {
	const idleTtlMs = options.idleTtlMs ?? 30 * 60 * 1000
	const maximumSessions = options.maximumSessions ?? 32
	const now = options.now ?? Date.now
	/** @type {Map<string, Session>} */
	const sessions = new Map()

	/** @type {Set<Promise<unknown>>} */
	const pending = new Set()
	let generation = 0
	const prune = () => pruneExpired(sessions, now())

	/** @param {() => import('@tevm/memory-client').MemoryClient | Promise<import('@tevm/memory-client').MemoryClient>} create */
	const add = async (create) => {
		prune()
		const startedIn = generation
		if (sessions.size + pending.size >= maximumSessions)
			throw new Error(`Session limit reached (${maximumSessions}). Close an existing session before creating another.`)

		// Reserve capacity before fork discovery or engine construction can yield.
		const starting = Promise.resolve().then(async () => {
			try {
				const { client, chainId, blockNumber } = await openClient(create, () => generation === startedIn)
				const handle = randomUUID()
				const expiresAt = now() + idleTtlMs
				sessions.set(handle, { client, expiresAt })
				return { handle, chainId, blockNumber, expiresAt: new Date(expiresAt).toISOString() }
			} finally {
				pending.delete(starting)
			}
		})
		pending.add(starting)
		return starting
	}

	return {
		createLocal: () => add(() => createMemoryClient({ mining: { auto: false } })),
		createFork: (input) => add(() => createForkClient(input)),
		get: (handle) => {
			prune()
			const session = sessions.get(handle)
			if (!session) {
				throw new Error(`Unknown or expired session handle: ${handle}`)
			}
			session.expiresAt = now() + idleTtlMs
			return session.client
		},
		runExclusive: async (handle, work) => {
			prune()
			const session = sessions.get(handle)
			if (!session) throw new Error(`Unknown or expired session handle: ${handle}`)
			if (session.closing) throw new Error(`Session is closing: ${handle}`)
			return enqueue(session, work, () => now() + idleTtlMs)
		},
		close: (handle) => closeSession(sessions, handle),
		closeAll: async () => {
			generation++
			const active = Array.from(sessions.keys(), (handle) => closeSession(sessions, handle))
			await Promise.all([Promise.allSettled(pending), ...active])
		},
		size: () => {
			prune()
			return sessions.size
		},
	}
}
