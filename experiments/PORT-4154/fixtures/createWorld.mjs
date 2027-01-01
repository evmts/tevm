import { readFileSync } from 'node:fs'
import { createContract } from '@tevm/contract'
import { createMemoryClient } from '@tevm/memory-client'
import solc from 'solc'
import { encodeAbiParameters, encodeDeployData, encodeFunctionData, keccak256, pad, toHex } from 'viem'

// viem ships Multicall3's creation code but does not export it.
const { multicall3Bytecode } = await import(new URL('./constants/contracts.js', import.meta.resolve('viem')).href)

/** @returns {{ Token: any, Vault: any, Books: any, PackedReader: any }} */
const compile = () => {
	const output = JSON.parse(
		solc.compile(
			JSON.stringify({
				language: 'Solidity',
				sources: { 'World.sol': { content: readFileSync(new URL('./World.sol', import.meta.url), 'utf8') } },
				settings: {
					evmVersion: 'cancun',
					optimizer: { enabled: true },
					outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
				},
			}),
		),
	)
	const errors = (output.errors ?? []).filter((e) => e.severity === 'error')
	if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'))
	return output.contracts['World.sol']
}

/** Address of holder `i`. */
export const holder = (i) => pad(toHex(0xabc000 + i), { size: 20 })

/**
 * Deploy the fixture contracts on a real ZEVM node and wrap them with the current `createContract`.
 * `client` counts requests and JSON bytes while `traffic.on` is true. Counting costs time, so keep it off while timing.
 */
export const createWorld = async () => {
	const { Token, Vault, Books, PackedReader } = compile()
	const node = createMemoryClient()
	const traffic = { on: false, requests: 0, bytes: 0 }
	const client = {
		request: async (/** @type {any} */ r) => {
			const result = await node.request(r)
			if (!traffic.on) return result
			traffic.requests++
			traffic.bytes += JSON.stringify(r).length + JSON.stringify(result ?? null).length
			return result
		},
	}
	const rpc = (method, params = []) => node.request({ method, params })
	const [me] = await rpc('eth_accounts')
	const send = async (to, data, from = me) => {
		const hash = await rpc('eth_sendTransaction', [{ from, ...(to ? { to } : {}), data, gas: '0xf42400' }])
		const receipt = await rpc('eth_getTransactionReceipt', [hash])
		if (receipt?.status !== '0x1') throw new Error(`Fixture transaction failed: ${JSON.stringify(receipt)}`)
		return receipt
	}
	const deploy = async (abi, bytecode, args) =>
		(await send(undefined, args ? encodeDeployData({ abi, bytecode: `0x${bytecode}`, args }) : `0x${bytecode}`))
			.contractAddress
	const token = createContract({ name: 'Token', abi: Token.abi }).withAddress(
		await deploy(Token.abi, Token.evm.bytecode.object),
	)
	const vault = createContract({ name: 'Vault', abi: Vault.abi }).withAddress(
		await deploy(Vault.abi, Vault.evm.bytecode.object, [token.address]),
	)
	const books = createContract({ name: 'Books', abi: Books.abi }).withAddress(
		await deploy(Books.abi, Books.evm.bytecode.object),
	)
	const multicallAddress = await deploy(undefined, multicall3Bytecode.slice(2))
	const packedAddress = await deploy(undefined, PackedReader.evm.bytecode.object)
	/** Send one of the contract's write actions in its own block. */
	const write = (action) => send(action.address, encodeFunctionData(action))
	return { node, client, traffic, rpc, me, token, vault, books, multicallAddress, packedAddress, write }
}

/**
 * Give `n` holders token and vault balances by writing the storage that `mint` and `seed` would write.
 * The caller mines a block afterwards.
 */
export const seedHolders = async (world, n) => {
	const slotOf = (who, slot) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [who, slot]))
	const word = (v) => pad(toHex(v), { size: 32 })
	const set = (contract, slot, value) => world.rpc('anvil_setStorageAt', [contract.address, slot, word(value)])
	let supply = 0n
	for (let i = 0; i < n; i++) {
		const balance = BigInt(1000 + i)
		supply += balance
		await set(world.token, slotOf(holder(i), 0n), balance)
		await set(world.vault, slotOf(holder(i), 0n), BigInt(10 + i))
		await set(world.vault, slotOf(holder(i), 1n), 1n)
	}
	const vaultAssets = 10_000_000n
	await set(world.token, slotOf(world.vault.address, 0n), vaultAssets)
	await set(world.token, word(1n), supply + vaultAssets)
	await set(world.vault, word(2n), BigInt(n) * 10n + (BigInt(n) * BigInt(n - 1)) / 2n)
	await world.rpc('evm_mine')
}
