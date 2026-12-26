import type { UseActionOptions } from '../hooks/useAction.js'
import type { CliActionOptions, CliClient } from './action-types.js'
import { connectViemClient, isViemAction } from './clients.js'
import {
	parseSessionBlockNumber,
	readSession,
	restoreSessionBlockNumber,
	withSessionLock,
	writeSession,
} from './session.js'

type Action<TParams, TResult> = Pick<
	UseActionOptions<TParams, TResult>,
	'actionName' | 'createParams' | 'executeAction'
>

const ALWAYS_MUTATING_ACTIONS = new Set([
	'set-account',
	'setAccount',
	'set-code',
	'setCode',
	'set-nonce',
	'setNonce',
	'set-storage-at',
	'setStorageAt',
	'mine',
	'load-state',
	'loadState',
	'deploy',
	'sendRawTransaction',
	'send-raw-transaction',
	'sol',
])

function nonempty(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

function isMutatingExecution(actionName: string, options: CliActionOptions): boolean {
	if (ALWAYS_MUTATING_ACTIONS.has(actionName)) {
		return true
	}
	return options['submit'] === true || options['queue'] === true
}

async function pinForkBlock(rpcUrl: string): Promise<string> {
	const upstream = await connectViemClient(rpcUrl)
	return (await upstream.getBlockNumber()).toString()
}

function toSafeForkBlock(forkBlock: string | undefined): number | undefined {
	if (!forkBlock) {
		return undefined
	}
	const parsed = parseSessionBlockNumber(forkBlock, 'forkBlock')
	if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
		throw new Error(`Session forkBlock ${parsed} exceeds Number.MAX_SAFE_INTEGER`)
	}
	return Number(parsed)
}

async function createRemoteMutationClient(rpcUrl: string): Promise<CliClient> {
	const { createPublicClient, http, testActions, toHex } = await import('viem')
	const base = createPublicClient({ transport: http(rpcUrl, { timeout: 30_000 }) }).extend(
		testActions({ mode: 'anvil' }),
	)
	const req = (method: string, params: unknown[] = []) =>
		base.request({ method: method as never, params: params as never })

	return Object.assign(base, {
		tevmMine: async (params?: { blocks?: number; interval?: number }) => {
			await req('evm_mine', params ? [{ blocks: toHex(params.blocks ?? 1), interval: params.interval ?? 1 }] : [])
			return {}
		},
		tevmSetAccount: async (params: {
			address: `0x${string}`
			balance?: bigint
			nonce?: bigint
			deployedBytecode?: `0x${string}`
			storage?: Record<string, string>
		}) => {
			if (params.balance !== undefined) await req('anvil_setBalance', [params.address, toHex(params.balance)])
			if (params.nonce !== undefined) await req('anvil_setNonce', [params.address, toHex(params.nonce)])
			if (params.deployedBytecode !== undefined) await req('anvil_setCode', [params.address, params.deployedBytecode])
			if (params.storage) {
				for (const [slot, val] of Object.entries(params.storage)) {
					await req('anvil_setStorageAt', [params.address, slot, val])
				}
			}
			return {}
		},
		tevmLoadState: async (state: `0x${string}`) => req('anvil_loadState', [state]),
		tevmDumpState: async () => req('anvil_dumpState', []) as Promise<`0x${string}`>,
		tevmClose: async () => undefined,
	}) as unknown as CliClient
}

/** Execute a CLI action with the selected RPC client and persist a named session on success. */
export async function executeDirectAction<TParams, TResult>(
	{ actionName, createParams, executeAction }: Action<TParams, TResult>,
	options: CliActionOptions,
) {
	if (options['submit'] === true && options['queue'] === true) {
		throw new Error('Choose either --submit or --queue, not both')
	}

	const sessionName = nonempty(options['session'])
	if (sessionName && options['local'] === true) {
		throw new Error('Choose either --session or --local, not both')
	}

	const mutating = isMutatingExecution(actionName, options)
	const explicitRpc = nonempty(options['rpc'])

	if (options['queue'] === true) {
		if (options['local'] === true || sessionName) {
			throw new Error(
				'--queue requires a persistent RPC server (--rpc); use --submit to mine transactions inside --local or --session runs',
			)
		}
	}

	const runWithClient = async () => {
		const session = sessionName ? readSession(sessionName) : undefined
		if (sessionName && !session) {
			throw new Error(`Session "${sessionName}" does not exist; create it with tevm session ${sessionName} --local`)
		}
		const local = options['local'] === true || (session !== undefined && session.forkUrl === undefined)
		const rpcUrl = session?.forkUrl || (local ? undefined : explicitRpc || 'http://localhost:8545')

		// Validate before a chain ID lookup, a fork probe, or local client initialization.
		const params = await createParams(options)
		if (isViemAction(actionName) && !session && !local) {
			const client = await connectViemClient(rpcUrl || 'http://localhost:8545')
			const result = await executeAction(client as unknown as CliClient, params)
			return result === undefined ? {} : result
		}

		if (
			mutating &&
			!session &&
			!local &&
			['set-account', 'setCode', 'setNonce', 'setStorageAt', 'mine', 'load-state'].includes(actionName)
		) {
			const remoteClient = await createRemoteMutationClient(rpcUrl || 'http://localhost:8545')
			const result = await executeAction(remoteClient, params)
			return result === undefined ? {} : result
		}

		const forkBlock = session?.forkBlock || (session && rpcUrl ? await pinForkBlock(rpcUrl) : undefined)
		const safeForkBlock = toSafeForkBlock(forkBlock)
		const { createMemoryClient } = await import('@tevm/memory-client')
		const client = createMemoryClient(
			rpcUrl ? { fork: { url: rpcUrl, ...(safeForkBlock !== undefined ? { blockNumber: safeForkBlock } : {}) } } : {},
		)
		try {
			await client.tevmReady()
			if (session?.state) await client.tevmLoadState(session.state)
			if (session) await restoreSessionBlockNumber(client, session)
			const result = await executeAction(client as unknown as CliClient, params)
			if (session && mutating) {
				writeSession({
					version: 2,
					name: session.name,
					...(rpcUrl ? { forkUrl: rpcUrl } : {}),
					...(forkBlock ? { forkBlock } : {}),
					blockNumber: (await client.getBlockNumber()).toString(),
					updatedAt: new Date().toISOString(),
					state: await client.tevmDumpState(),
				})
			}
			return result === undefined ? {} : result
		} finally {
			await client.tevmClose()
		}
	}

	if (sessionName && mutating) {
		return withSessionLock(sessionName, runWithClient)
	}
	return runWithClient()
}
