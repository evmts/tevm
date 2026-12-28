import { concat, pad } from 'viem'
import { iterateErc20BalanceSlotCandidates } from './erc20BalanceSlotCandidates.js'
import { isExecutionRevert } from './isExecutionRevert.js'
import { readErc20Balance } from './readErc20Balance.js'
import { readRpcErrorCode, walkErrorChain } from './readExecutionRevert.js'
import { withSnapshot } from './withSnapshot.js'
import { withStorageRollback } from './withStorageRollback.js'

const EMPTY_BALANCE_RETURN_RE = /^balanceOf on .* returned 0x, not a uint256$/

/**
 * Read the token's storage keys from its balanceOf access list.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Address} erc20
 * @param {import('viem').Address} holder
 * @returns {Promise<import('viem').Hex[]>}
 */
async function accessListKeys(client, erc20, holder) {
	try {
		const { accessList = [] } = /** @type {{accessList?: {address: string; storageKeys?: import('viem').Hex[]}[]}} */ (
			await client.request({
				method: 'eth_createAccessList',
				params: [{ to: erc20, data: concat(['0x70a08231', pad(holder)]) }, 'latest'],
			})
		)
		return accessList
			.filter((entry) => entry?.address?.toLowerCase() === erc20.toLowerCase())
			.flatMap((entry) => entry.storageKeys ?? [])
	} catch {
		return []
	}
}

/**
 * Probe with distinct nonzero words that together exercise all 256 bits.
 * Reverts, halts and non-uint256 probe outputs (e.g. overwriting an EIP-1967 proxy implementation slot)
 * simply indicate a non-balance slot rather than aborting discovery.
 * @param {(word: import('viem').Hex) => Promise<bigint>} read
 * @returns {Promise<boolean>}
 */
async function provesBalanceSlot(read) {
	try {
		for (const byte of ['aa', '55']) {
			const word = /** @type {import('viem').Hex} */ (`0x${byte.repeat(32)}`)
			if ((await read(word)) !== BigInt(word)) return false
		}
		return true
	} catch (error) {
		if (isExecutionRevert(error)) return false
		if (error instanceof Error && EMPTY_BALANCE_RETURN_RE.test(error.message)) return false
		throw error
	}
}

/** @param {unknown} error */
const isUnsupportedStateOverride = (error) => {
	const code = readRpcErrorCode(error)
	if (code === -32602 || code === -32601 || code === -32004) return true
	return walkErrorChain(error).some((node) =>
		/too many arguments|(?:state overrides?).*(?:unsupported|not supported)/i.test(String(node['message'] ?? '')),
	)
}

/**
 * Prove a balance slot with call overrides or, on unsupported backends, an exclusive snapshot.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {{erc20: import('viem').Address; address: import('viem').Address}} params
 * @param {import('viem').Hex} [slot] Explicit candidate.
 * @returns {Promise<import('viem').Hex>}
 */
export async function findErc20BalanceSlot(client, { erc20, address }, slot) {
	// Verify baseline ERC-20 balanceOf before probing so EOAs / non-tokens fail fast with a clear error.
	await readErc20Balance(client, erc20, address)
	const candidates = slot
		? [slot]
		: iterateErc20BalanceSlotCandidates(address, await accessListKeys(client, erc20, address))
	let useSnapshot = false
	let tested = 0
	for (const key of candidates) {
		tested++
		if (!useSnapshot) {
			try {
				if (await provesBalanceSlot((word) => readErc20Balance(client, erc20, address, { [key]: word }))) return key
				continue
			} catch (error) {
				if (!isUnsupportedStateOverride(error)) throw error
				useSnapshot = true
			}
		}
		const matched = await withStorageRollback(client, erc20, key, (write) =>
			withSnapshot(client, () =>
				provesBalanceSlot(async (word) => {
					await write(word)
					return readErc20Balance(client, erc20, address)
				}),
			),
		)
		if (matched) return key
	}
	if (slot)
		throw new Error(
			`Slot ${slot} on ERC-20 ${erc20} does not hold the full balance of ${address} in an unpacked 256-bit word`,
		)
	throw new Error(
		`Could not find the balance storage slot of ${address} on ERC-20 ${erc20}: none of ${tested} candidate keys passed balanceOf probes. Pass an explicit slot for an unpacked balance. Balances packed with other data are not supported.`,
	)
}
