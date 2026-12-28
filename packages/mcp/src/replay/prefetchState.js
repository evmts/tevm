import { padHex, toHex } from 'viem'

const RING = 8_191n
const QUEUE = [0n, 1n, 2n, 3n]

/** Contracts whose state the engine reads when it opens a block: EIP-4788, EIP-2935, EIP-7002 and EIP-7251. */
const BEACON_ROOTS = '0x000f3df6d732807ef1319fb7b8bb8522d0beac02'
const BLOCK_HASHES = '0x0000f90827f1c53a10cb7a02335b175320002935'
const WITHDRAWALS = '0x00000961ef480eb55e80d19ad83579a64c007002'
const CONSOLIDATIONS = '0x0000bbddc7ce488642fb579f8b00f3a590007251'
/** @type {ReadonlySet<string>} */
export const SYSTEM_CONTRACTS = new Set([BEACON_ROOTS, BLOCK_HASHES, WITHDRAWALS, CONSOLIDATIONS])

/**
 * State that the engine itself reads when it opens a block.
 * @param {import('./types.js').BlockEnvironment} block
 * @returns {Array<{address: import('viem').Address, slots: bigint[]}>}
 */
const systemState = ({ number, timestamp }) => {
	const root = BigInt(timestamp) % RING
	return [
		{ address: BEACON_ROOTS, slots: [root, root + RING] },
		{ address: BLOCK_HASHES, slots: [(BigInt(number) - 1n) % RING] },
		{ address: WITHDRAWALS, slots: QUEUE },
		{ address: CONSOLIDATIONS, slots: QUEUE },
	]
}

/**
 * Loads the state that transactions will read, in parallel. The engine reads one value at a time and waits for each,
 * so a transaction with 60 storage reads would otherwise wait for 60 round trips.
 *
 * `eth_createAccessList` names the values in one request. It is only a hint: endpoints without it, and values it misses,
 * cost time but never change a result.
 *
 * @param {Pick<import('./loadTransactionCase.js').ReplayCase, 'reader' | 'accessList' | 'block'>} replayCase - Case with a cached reader.
 * @param {ReadonlyArray<import('./types.js').MinedTransaction>} transactions - Transactions that will run.
 * @returns {Promise<void>}
 *
 * @example
 * ```js
 * import { prefetchState } from './prefetchState.js'
 *
 * await prefetchState(replayCase, [replayCase.transaction])
 * ```
 */
export const prefetchState = async ({ reader, accessList, block }, transactions) => {
	await Promise.all([
		Promise.allSettled(
			systemState(block).flatMap(({ address, slots }) => [
				reader.account(address),
				...slots.map((slot) => reader.storage(address, padHex(toHex(slot), { size: 32 }))),
			]),
		),
		...transactions.map(async (transaction) => {
			const { from, to } = transaction
			// Settled at once. A read that fails during the next request would otherwise end the process.
			const known = Promise.allSettled([from, ...(to ? [to] : [])].map((address) => reader.account(address)))
			const listed = await accessList(transaction).catch(() => [])
			await Promise.allSettled([
				known,
				...listed.flatMap(({ address, storageKeys }) => [
					reader.account(address),
					...storageKeys.map((slot) => reader.storage(address, slot)),
				]),
			])
		}),
	])
	// The run that follows reads failed values again and reports them if they still fail.
	reader.forgetFailures()
}
