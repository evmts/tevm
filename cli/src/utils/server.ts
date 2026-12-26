import type { Server as HttpServer } from 'node:http'
import { type Common, getCommonByChainId, tevmDefault } from '@tevm/common'
import type { MemoryClient } from '@tevm/memory-client'
import { createLoggingRequestProxy } from '../stores/logStore.js'

const DECIMAL_UINT_RE = /^(0|[1-9][0-9]*)$/
const VALID_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])

/** Parse and validate a non-negative decimal fork block number. */
export const parseForkBlock = (value: string): number => {
	const trimmed = value.trim()
	if (!DECIMAL_UINT_RE.test(trimmed)) {
		throw new Error('Fork block must be a non-negative safe integer; omit it for latest')
	}
	const block = Number(trimmed)
	if (!Number.isSafeInteger(block)) {
		throw new Error('Fork block must be a non-negative safe integer; omit it for latest')
	}
	return block
}

/** Resolve a canonical chain definition or synthesize a custom chain for an unregistered numeric ID. */
export const resolveServerChain = (chainId: string): Common => {
	const trimmed = chainId.trim()
	if (!DECIMAL_UINT_RE.test(trimmed)) {
		throw new Error('Chain ID must be an unsigned safe integer')
	}
	const id = Number(trimmed)
	if (!Number.isSafeInteger(id)) {
		throw new Error('Chain ID must be an unsigned safe integer')
	}
	return getCommonByChainId(id) ?? { ...tevmDefault, id, name: `ZEVM ${id}` }
}

/** Start a JSON-RPC server backed by a local or forked memory client. */
export async function initializeServer({
	port,
	host,
	chainId,
	verbose,
	fork,
	forkBlockNumber,
	loggingLevel,
}: {
	port: number
	host: string
	chainId: string
	fork?: string | undefined
	forkBlockNumber: string
	loggingLevel: string
	verbose: boolean
}): Promise<{ client: MemoryClient; server: HttpServer }> {
	if (!Number.isSafeInteger(port) || port < 0 || port > 65_535) {
		throw new Error(`Port must be an integer between 0 and 65535; received ${port}`)
	}
	if (loggingLevel && !VALID_LOG_LEVELS.has(loggingLevel)) {
		throw new Error(`Invalid logging level "${loggingLevel}"; expected one of ${[...VALID_LOG_LEVELS].join(', ')}`)
	}
	const chain = resolveServerChain(chainId)
	const [{ createMemoryClient }, { createServer }] = await Promise.all([
		import('@tevm/memory-client'),
		import('@tevm/server'),
	])

	const client = createMemoryClient({
		common: chain,
		...(fork?.length
			? {
					fork: {
						url: fork,
						...(forkBlockNumber && forkBlockNumber !== 'latest'
							? { blockNumber: parseForkBlock(forkBlockNumber) }
							: {}),
					},
				}
			: {}),
	})

	try {
		await client.tevmReady()
	} catch (error) {
		await client.tevmClose().catch(() => undefined)
		throw error
	}

	if (verbose) {
		const originalRequest = client.request
		client.request = createLoggingRequestProxy(originalRequest, verbose)
	}

	const server = createServer(client)

	const handleShutdown = () => {
		server.closeIdleConnections?.()
		const forceCloseTimer = setTimeout(() => {
			server.closeAllConnections?.()
		}, 1_000)
		forceCloseTimer.unref?.()
		server.close(() => {
			clearTimeout(forceCloseTimer)
			void client.tevmClose().catch(() => undefined)
		})
	}

	const detachSignals = () => {
		process.off('SIGINT', handleShutdown)
		process.off('SIGTERM', handleShutdown)
	}

	try {
		await new Promise<void>((resolve, reject) => {
			const onError = (error: Error) => {
				server.off('listening', onListening)
				reject(error)
			}
			const onListening = () => {
				server.off('error', onError)
				resolve()
			}
			server.once('error', onError)
			server.once('listening', onListening)
			server.listen(port, host)
		})
	} catch (error) {
		await client.tevmClose().catch(() => undefined)
		throw error
	}

	process.on('SIGINT', handleShutdown)
	process.on('SIGTERM', handleShutdown)
	server.once('close', detachSignals)

	return { client, server }
}
