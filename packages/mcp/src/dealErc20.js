import { encodeAbiParameters, encodeFunctionData, keccak256, pad, parseAbi, toHex } from 'viem'
import { rpc } from './rpc.js'
import { withSnapshot } from './withSnapshot.js'

const balanceOfAbi = parseAbi(['function balanceOf(address) view returns (uint256)'])
const probeSlots = 64
const maxUint256 = 2n ** 256n - 1n

/**
 * Reads `balanceOf(holder)` from a token.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {`0x${string}`} token - Token address.
 * @param {string} data - Encoded `balanceOf` calldata.
 * @returns {Promise<bigint | undefined>} The balance, or undefined when the call fails.
 */
const readBalance = async (client, token, data) => {
	try {
		const raw = /** @type {string} */ (await rpc(client, 'eth_call', [{ to: token, data }, 'latest']))
		return raw.length === 66 ? BigInt(raw) : undefined
	} catch {
		return undefined
	}
}

/**
 * Computes a mapping entry's storage key for Solidity (`keccak(key . slot)`) or Vyper (`keccak(slot . key)`).
 *
 * @param {`0x${string}`} holder - Mapping key.
 * @param {bigint} slot - Mapping base slot.
 * @param {'solidity' | 'vyper'} layout - Compiler layout.
 * @returns {`0x${string}`} Storage key.
 */
const mappingKey = (holder, slot, layout) => {
	return layout === 'solidity'
		? keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [holder, slot]))
		: keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }], [slot, holder]))
}

/**
 * Writes a sentinel to a candidate key inside a reverted snapshot and checks `balanceOf` reads it back.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{token: `0x${string}`, data: string, sentinel: bigint}} probe - Token, calldata, and sentinel value.
 * @param {`0x${string}`} key - Candidate storage key.
 * @returns {Promise<boolean>} Whether the key holds the holder's balance.
 */
const keyControlsBalance = (client, probe, key) =>
	withSnapshot(client, async () => {
		await rpc(client, 'anvil_setStorageAt', [probe.token, key, pad(toHex(probe.sentinel))])
		return (await readBalance(client, probe.token, probe.data)) === probe.sentinel
	})

/**
 * Lists candidate storage keys: the caller's slot, else keys `balanceOf` touches, then common mapping slots.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{token: `0x${string}`, holder: `0x${string}`, data: string, slot?: string}} input - Deal target.
 * @returns {Promise<Array<{key: `0x${string}`, method: string, mappingSlot?: string, layout?: string}>>} Ordered candidates.
 */
const candidateKeys = async (client, input) => {
	/** @type {Array<'solidity' | 'vyper'>} */
	const layouts = ['solidity', 'vyper']
	const mappingSlot = input.slot
	if (mappingSlot !== undefined) {
		const slot = BigInt(mappingSlot)
		return layouts.map((layout) => ({
			key: mappingKey(input.holder, slot, layout),
			method: 'override',
			mappingSlot,
			layout,
		}))
	}
	const list = /** @type {{accessList?: Array<{address: string, storageKeys: Array<`0x${string}`>}>}} */ (
		await rpc(client, 'eth_createAccessList', [{ to: input.token, data: input.data }, 'latest']).catch(() => ({}))
	)
	const touched = (list.accessList ?? [])
		.filter((entry) => entry.address.toLowerCase() === input.token.toLowerCase())
		.flatMap((entry) => entry.storageKeys.map((key) => ({ key, method: 'accessList' })))
	const probed = Array.from({ length: probeSlots }, (_, slot) =>
		layouts.map((layout) => ({
			key: mappingKey(input.holder, BigInt(slot), layout),
			method: 'probe',
			mappingSlot: String(slot),
			layout,
		})),
	).flat()
	return [...touched, ...probed]
}

/**
 * Writes the balance word and verifies `balanceOf` reads it back. On any mismatch or failure it restores the
 * previous storage word before throwing, so a failed deal never leaves a partial write behind.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{token: `0x${string}`, data: string, amount: bigint}} target - Token, `balanceOf` calldata, and amount.
 * @param {`0x${string}`} key - Storage key that controls the balance.
 * @returns {Promise<bigint>} The verified balance.
 */
const writeVerified = async (client, target, key) => {
	const previousWord = /** @type {string} */ (await rpc(client, 'eth_getStorageAt', [target.token, key, 'latest']))
	try {
		await rpc(client, 'anvil_setStorageAt', [target.token, key, pad(toHex(target.amount))])
		const balance = await readBalance(client, target.token, target.data)
		if (balance !== target.amount) throw new Error(`Wrote ${key} but balanceOf returned ${balance}`)
		return balance
	} catch (error) {
		await rpc(client, 'anvil_setStorageAt', [target.token, key, pad(/** @type {`0x${string}`} */ (previousWord))])
		throw error
	}
}

/**
 * Sets an ERC-20 balance by finding the storage key behind `balanceOf(holder)` and overwriting it.
 * Discovery tries keys from `eth_createAccessList`, then Solidity and Vyper mapping slots 0-63,
 * verifying each inside a reverted snapshot. `totalSupply` is not adjusted. If the final write does not
 * read back, the previous storage word is restored before the error is thrown.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{token: `0x${string}`, holder: `0x${string}`, amount: string, slot?: string}} input - Token, holder, uint256 amount, and optional mapping slot.
 * @returns {Promise<Record<string, unknown>>} The written key, discovery method, and balances before and after.
 *
 * @example
 * ```js
 * import { dealErc20 } from './dealErc20.js'
 *
 * await dealErc20(client, { token: usdc, holder: me, amount: '1000000000' })
 * ```
 */
export const dealErc20 = async (client, input) => {
	const amount = BigInt(input.amount)
	if (amount < 0n || amount > maxUint256) throw new Error(`amount must be a uint256: ${input.amount}`)
	const data = encodeFunctionData({ abi: balanceOfAbi, functionName: 'balanceOf', args: [input.holder] })
	const previousBalance = await readBalance(client, input.token, data)
	if (previousBalance === undefined) throw new Error(`${input.token} does not answer balanceOf(address) with a uint256`)
	// Flip the lowest bit so the sentinel differs from the current balance and stays inside uint256.
	const sentinel = amount === previousBalance ? amount ^ 1n : amount
	const probe = { token: input.token, data, sentinel }
	for (const candidate of await candidateKeys(client, { ...input, data })) {
		if (!(await keyControlsBalance(client, probe, candidate.key))) continue
		const balance = await writeVerified(client, { token: input.token, data, amount }, candidate.key)
		const { key: storageKey, ...discovery } = candidate
		return { token: input.token, holder: input.holder, storageKey, ...discovery, previousBalance, balance }
	}
	const hint = input.slot === undefined ? 'Pass the balances mapping slot explicitly.' : 'Check the slot and layout.'
	throw new Error(`Could not find the balance storage slot for ${input.holder} on ${input.token}. ${hint}`)
}
