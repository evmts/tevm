import { keccak256, toHex } from 'viem'
import { rpc } from './rpc.js'
import { toJsonValue } from './toJsonValue.js'

/**
 * @typedef {ReturnType<typeof import('./createSessionManager.js').createSessionManager>} Sessions
 */

/**
 * Reads account balance, nonce, code, and an optional storage slot.
 *
 * @param {{session: string, address: `0x${string}`, storageSlot?: string, includeCachedStorage: boolean}} args - Tool input.
 * @param {Sessions} sessions - Session manager.
 */
const getAccount = (args, sessions) =>
	sessions.withSession(args.session, async (client) => {
		const account = await client.tevmGetAccount({ address: args.address })
		const storageValue = args.storageSlot
			? await client.getStorageAt({ address: args.address, slot: toHex(BigInt(args.storageSlot)) })
			: undefined
		return toJsonValue({
			address: account.address,
			balance: account.balance,
			nonce: account.nonce,
			code: account.deployedBytecode,
			codeHash: keccak256(account.deployedBytecode),
			isContract: account.deployedBytecode !== '0x',
			isEmpty: account.deployedBytecode === '0x' && account.balance === 0n && account.nonce === 0n,
			...(args.includeCachedStorage ? { cachedStorage: account.storage } : {}),
			...(args.storageSlot ? { storageSlot: args.storageSlot, storageValue } : {}),
		})
	})

/**
 * Overwrites balance, nonce, code, or storage without a transaction.
 *
 * @param {{session: string, address: `0x${string}`, balance?: string, nonce?: string, code?: `0x${string}`, storage?: Record<string, string>}} args - Tool input.
 * @param {Sessions} sessions - Session manager.
 */
const setAccount = (args, sessions) =>
	sessions.withSession(args.session, async (client) => {
		const storage = args.storage
			? Object.fromEntries(
					Object.entries(args.storage).map(([slot, value]) => [toHex(BigInt(slot)), toHex(BigInt(value))]),
				)
			: undefined
		await client.tevmSetAccount({
			address: args.address,
			...(args.balance ? { balance: BigInt(args.balance) } : {}),
			...(args.nonce ? { nonce: BigInt(args.nonce) } : {}),
			...(args.code ? { deployedBytecode: args.code } : {}),
			...(storage ? { storage } : {}),
		})
		return { updated: true, address: args.address }
	})

/**
 * MCP handlers that inspect or directly modify chain state.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { stateTools } from './stateTools.js'
 *
 * await stateTools.evm_mine({ session, blockCount: 1 }, sessions)
 * ```
 */
export const stateTools = {
	evm_get_account: getAccount,
	evm_set_account: setAccount,
	evm_mine: (/** @type {{session: string, blockCount: number, intervalSeconds?: number}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) => {
			const result = await client.tevmMine({
				blocks: args.blockCount,
				...(args.intervalSeconds !== undefined ? { interval: args.intervalSeconds } : {}),
			})
			return toJsonValue({ result, blockNumber: await client.getBlockNumber() })
		}),
	evm_get_block: (
		/** @type {{session: string, blockNumber?: string, blockHash?: `0x${string}`, includeTransactions: boolean}} */ args,
		sessions,
	) =>
		sessions.withSession(args.session, async (client) => {
			const includeTransactions = args.includeTransactions
			const block = await client.getBlock(
				args.blockHash
					? { blockHash: args.blockHash, includeTransactions }
					: args.blockNumber
						? { blockNumber: BigInt(args.blockNumber), includeTransactions }
						: { includeTransactions },
			)
			return toJsonValue(block)
		}),
	evm_get_transaction_receipt: (/** @type {{session: string, transactionHash: `0x${string}`}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) =>
			toJsonValue(await client.getTransactionReceipt({ hash: args.transactionHash })),
		),
	evm_get_txpool: (/** @type {{session: string}} */ args, sessions) =>
		sessions.withSession(args.session, async (client) => {
			const [content, status] = await Promise.all([rpc(client, 'txpool_content'), rpc(client, 'txpool_status')])
			return toJsonValue({ status, content })
		}),
}
