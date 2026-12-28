/** Activation times from go-ethereum's chain specs and the Optimism superchain registry. */
/** @type {Record<number, ReadonlyArray<readonly [number, string]>>} */
const SCHEDULES = {
	1: [
		[1681338455, 'shanghai'],
		[1710338135, 'cancun'],
		[1746612311, 'prague'],
		[1764798551, 'osaka'],
		[1800974423, 'amsterdam'],
	],
	11155111: [
		[1677557088, 'shanghai'],
		[1706655072, 'cancun'],
		[1741159776, 'prague'],
		[1760427360, 'osaka'],
		[1791294816, 'amsterdam'],
	],
}

/**
 * Activation blocks of Polygon chains, from the Bor chain config. Their headers do not show later forks. Madhugiri and
 * Lisovo bring Osaka's rules.
 * @type {Record<number, ReadonlyArray<readonly [number, string]>>}
 */
const POLYGON_BLOCKS = {
	137: [
		[23850000, 'london'],
		[50523000, 'shanghai'],
		[54876000, 'cancun'],
		[73440256, 'prague'],
		[80084800, 'osaka'],
	],
	80002: [
		[73100, 'shanghai'],
		[5423600, 'cancun'],
		[22765056, 'prague'],
		[28899616, 'osaka'],
	],
}

/** ArbOS versions that brought each fork to Arbitrum chains, from Offchain Labs' go-ethereum. */
const ARBOS_VERSIONS = /** @type {const} */ ([
	[11, 'shanghai'],
	[20, 'cancun'],
	[40, 'prague'],
	[50, 'osaka'],
])

/**
 * Chooses the EVM rules for a block. Known chains use their activation times. Other chains use the header fields that
 * each fork introduced, which cannot tell Osaka from Prague, so `alternates` lists the forks worth trying when the
 * result does not match the receipt.
 *
 * @param {number} chainId - Chain ID.
 * @param {Record<string, unknown>} header - JSON-RPC block.
 * @returns {{hardfork: string, alternates: string[]}} The fork to use first, and the others.
 *
 * @example
 * ```js
 * import { hardforkForBlock } from './hardforkForBlock.js'
 *
 * hardforkForBlock(1, { timestamp: '0x6930b057' }).hardfork // 'osaka'
 * ```
 */
export const hardforkForBlock = (chainId, header) => {
	const schedule = SCHEDULES[chainId]
	if (schedule) {
		const timestamp = Number(header['timestamp'])
		return { hardfork: schedule.findLast(([time]) => timestamp >= time)?.[1] ?? 'paris', alternates: [] }
	}
	const polygon = POLYGON_BLOCKS[chainId]
	if (polygon) {
		const number = Number(header['number'])
		return { hardfork: polygon.findLast(([block]) => number >= block)?.[1] ?? 'berlin', alternates: [] }
	}
	if (header['l1BlockNumber'] && typeof header['mixHash'] === 'string') {
		// Arbitrum stores its version in the third quarter of this field.
		const version = Number(`0x${header['mixHash'].slice(34, 50)}`)
		return { hardfork: ARBOS_VERSIONS.findLast(([first]) => version >= first)?.[1] ?? 'paris', alternates: [] }
	}
	if (header['blockAccessListHash']) return { hardfork: 'amsterdam', alternates: ['osaka'] }
	if (header['requestsHash']) return { hardfork: 'osaka', alternates: ['prague'] }
	if (header['parentBeaconBlockRoot']) return { hardfork: 'cancun', alternates: ['prague', 'osaka'] }
	if (header['withdrawalsRoot']) return { hardfork: 'shanghai', alternates: ['cancun'] }
	return { hardfork: header['baseFeePerGas'] ? 'cancun' : 'berlin', alternates: ['shanghai', 'london'] }
}
