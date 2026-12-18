import { createMemoryClient } from '@tevm/memory-client'
import type { UseActionOptions } from '../hooks/useAction.js'
import type { CliActionOptions, CliClient } from './action-types.js'
import { isViemAction, loadViemClient } from './clients.js'
import { lockSession, readSession, restoreSessionBlockNumber, writeSession } from './session.js'
import { restoreSessionTransactions, saveSessionTransactions } from './session-transactions.js'

type Action<TParams, TResult> = Pick<
	UseActionOptions<TParams, TResult>,
	'actionName' | 'createParams' | 'executeAction'
>

function nonempty(value: unknown) {
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

async function pinForkBlock(rpcUrl: string) {
	const upstream = await loadViemClient(rpcUrl)
	if (!upstream) throw new Error('Failed to load fork upstream')
	return (await upstream.getBlockNumber()).toString()
}

/** Execute a CLI action with the selected RPC client and persist a named session on success. */
export async function executeDirectAction<TParams, TResult>(
	action: Action<TParams, TResult>,
	options: CliActionOptions,
) {
	const sessionName = nonempty(options['session'])
	const queue = options['queue'] === true
	if (queue && !sessionName) throw new Error('--queue requires a named --session for later mining')
	if (queue && options['submit']) throw new Error('--queue cannot be combined with --submit')
	const release = sessionName ? await lockSession(sessionName) : undefined
	try {
		return await runAction(action, options, queue, sessionName)
	} finally {
		release?.()
	}
}

async function runAction<TParams, TResult>(
	{ actionName, createParams, executeAction }: Action<TParams, TResult>,
	options: CliActionOptions,
	queue: boolean,
	sessionName: string | undefined,
) {
	const session = sessionName ? readSession(sessionName) : undefined
	if (sessionName && !session) {
		throw new Error(`Session "${sessionName}" does not exist; create it with tevm session ${sessionName} --local`)
	}
	const local = options['local'] === true || (session !== undefined && session.forkUrl === undefined)
	const rpcUrl = session?.forkUrl || (local ? undefined : nonempty(options['rpc']) || 'http://localhost:8545')
	if (isViemAction(actionName) && !session && !local) {
		const client = await loadViemClient(rpcUrl || 'http://localhost:8545')
		if (!client) throw new Error('Failed to create Viem client')
		const result = await executeAction(client as unknown as CliClient, await createParams(options))
		return result === undefined ? {} : result
	}

	const forkBlock = session?.forkBlock || (session && rpcUrl ? await pinForkBlock(rpcUrl) : undefined)
	const pending = session?.pendingTransactions ?? []
	const client = createMemoryClient({
		...(rpcUrl ? { fork: { url: rpcUrl, ...(forkBlock ? { blockNumber: Number(forkBlock) } : {}) } } : {}),
		...(queue || pending.length ? { mining: { auto: false } } : {}),
	})
	try {
		await client.tevmReady()
		if (session?.state) await client.tevmLoadState(session.state)
		if (session) await restoreSessionBlockNumber(client, session)
		await restoreSessionTransactions(client, pending)
		const result = await executeAction(client as unknown as CliClient, await createParams(options))
		if (session) {
			const pendingTransactions = await saveSessionTransactions(client, pending)
			writeSession({
				...(pendingTransactions.length ? { pendingTransactions } : {}),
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
