import type { Server as HttpServer } from 'node:http'
import { type Common, getCommonByChainId, tevmDefault } from '@tevm/common'
import { createMemoryClient, type MemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { createLoggingRequestProxy } from '../stores/logStore.js'

export const parseForkBlock = (value: string): number => {
	const block = Number(value)
	if (!Number.isSafeInteger(block) || block < 0)
		throw new Error('Fork block must be a non-negative safe integer; omit it for latest')
	return block
}

export const resolveServerChain = (chainId: string): Common => {
	const id = Number(chainId)
	if (!Number.isSafeInteger(id) || id < 0) throw new Error('Chain ID must be an unsigned safe integer')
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
}: {
	port: number
	host: string
	chainId: string
	fork?: string
	forkBlockNumber: string
	loggingLevel: string
	verbose: boolean
}): Promise<{ client: MemoryClient; server: HttpServer }> {
	const chain = resolveServerChain(chainId)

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
	await client.tevmReady()

	// Add request logging if verbose mode is enabled
	if (verbose) {
		const originalRequest = client.request
		client.request = createLoggingRequestProxy(originalRequest, verbose)
	}

	const server = createServer(client)

	const handleShutdown = () => {
		server.close(() => {
			void client.tevmClose()
		})
	}

	process.on('SIGINT', handleShutdown)
	process.on('SIGTERM', handleShutdown)

	await new Promise<void>((resolve) => {
		server.listen(port, host, () => {
			resolve()
		})
	})

	return { client, server }
}
