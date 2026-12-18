import { dealErc20 } from './dealErc20.js'
import { rpc } from './rpc.js'
import { simulateBundle } from './simulateBundle.js'
import { toJsonValue } from './toJsonValue.js'
import { traceCall } from './traceCall.js'

/**
 * @typedef {ReturnType<typeof import('./createSessionManager.js').createSessionManager>} Sessions
 */

/**
 * MCP handlers for agent workflows: impersonation, snapshots, ERC-20 deals, bundle simulation, and tracing.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { agentTools } from './agentTools.js'
 *
 * const { snapshotId } = await agentTools.evm_snapshot({ session }, sessions)
 * ```
 */
export const agentTools = {
	evm_impersonate: async (
		/** @type {{session: string, address: `0x${string}`, action: 'start' | 'stop'}} */ args,
		sessions,
	) =>
		sessions.withSession(args.session, async (client) => {
			const method = args.action === 'start' ? 'anvil_impersonateAccount' : 'anvil_stopImpersonatingAccount'
			await rpc(client, method, [args.address])
			return { address: args.address, impersonating: args.action === 'start' }
		}),
	evm_snapshot: async (/** @type {{session: string}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) => {
			const snapshotId = /** @type {string} */ (await rpc(client, 'evm_snapshot'))
			return toJsonValue({ snapshotId, blockNumber: await client.getBlockNumber() })
		}),
	evm_revert: async (/** @type {{session: string, snapshotId: string}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) => {
			const reverted = (await rpc(client, 'evm_revert', [args.snapshotId])) === true
			return toJsonValue({
				reverted,
				snapshotId: args.snapshotId,
				blockNumber: await client.getBlockNumber(),
				...(reverted
					? {
							note: 'The snapshot and every snapshot taken after it are consumed. Call evm_snapshot again to branch from this state.',
						}
					: { note: 'Unknown, consumed, or evicted snapshot id (the engine keeps 64); state is unchanged.' }),
			})
		}),
	evm_deal_erc20: async (
		/** @type {{session: string, token: `0x${string}`, holder: `0x${string}`, amount: string, slot?: string}} */ args,
		sessions,
	) => sessions.withSession(args.session, async (client) => toJsonValue(await dealErc20(client, args))),
	evm_simulate_bundle: async (
		/** @type {{session: string, calls: import('./simulateBundle.js').BundleCall[], stopOnRevert: boolean}} */ args,
		sessions,
	) => sessions.withSession(args.session, async (client) => toJsonValue(await simulateBundle(client, args))),
	evm_trace_call: async (/** @type {import('./traceCall.js').TraceInput & {session: string}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) => toJsonValue(await traceCall(client, args))),
}
