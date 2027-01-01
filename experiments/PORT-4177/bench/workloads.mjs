import { createHttpClient } from '@tevm/http-client'
import { createPublicClient, encodeDeployData, encodeFunctionData, getContractAddress, http, toHex } from 'viem'
import { createFlightClient } from '../src/index.js'
import { compile } from './compile.mjs'

export const { Coin, Vault, Pool } = compile()
export const amount = 1000n

/** Today's client, one awaited action at a time. */
export const today = (url) => {
	const client = createHttpClient({ url })
	const mined = { addToBlockchain: true }
	return {
		client,
		setup: async (users) => {
			const from = users[0]
			const coin = (await client.tevm.deploy({ from, ...Coin })).createdAddress
			const vault = (await client.tevm.deploy({ from, ...Vault, args: [coin] })).createdAddress
			for (const user of users) {
				await client.tevm.contract({
					from,
					to: coin,
					abi: Coin.abi,
					functionName: 'mint',
					args: [user, amount],
					...mined,
				})
				await client.tevm.contract({
					from: user,
					to: coin,
					abi: Coin.abi,
					functionName: 'approve',
					args: [vault, amount],
					...mined,
				})
				await client.tevm.contract({
					from: user,
					to: vault,
					abi: Vault.abi,
					functionName: 'deposit',
					args: [amount],
					...mined,
				})
			}
			const deposits = (await client.tevm.contract({ to: vault, abi: Vault.abi, functionName: 'deposits' })).data
			const held = (await client.tevm.contract({ to: coin, abi: Coin.abi, functionName: 'balanceOf', args: [vault] }))
				.data
			return { deposits, held }
		},
		route: async (from, pools) => {
			let value = 10n ** 21n
			for (const to of pools) {
				const out = (await client.tevm.contract({ to, abi: Pool.abi, functionName: 'quote', args: [value] })).data
				await client.tevm.contract({ from, to, abi: Pool.abi, functionName: 'swap', args: [value, out], ...mined })
				value = out
			}
			return value
		},
		balances: async (users) => {
			const values = []
			for (const address of users) values.push(await client.getBalance({ address }))
			return values
		},
	}
}

/**
 * The best hand-written use of the current stack: viem batching, addresses predicted from nonces,
 * and every request sent as soon as its inputs are known.
 */
export const batched = (url) => {
	const client = createPublicClient({ transport: http(url, { retryCount: 0, batch: { batchSize: 1000, wait: 0 } }) })
	const send = (from, to, data) =>
		client.request({ method: 'eth_sendTransaction', params: [{ from, ...(to ? { to } : {}), data }] })
	const call = ({ abi }, functionName, args) => encodeFunctionData({ abi, functionName, args })
	const confirm = async (hashes) => {
		const receipts = await Promise.all(
			hashes.map((hash) => client.request({ method: 'eth_getTransactionReceipt', params: [hash] })),
		)
		if (receipts.some((receipt) => receipt?.status !== '0x1')) throw new Error('transaction reverted')
	}
	return {
		setup: async (users) => {
			const from = users[0]
			const nonce = BigInt(await client.request({ method: 'eth_getTransactionCount', params: [from, 'latest'] }))
			const coin = getContractAddress({ from, nonce })
			const vault = getContractAddress({ from, nonce: nonce + 1n })
			const pending = [
				send(from, undefined, encodeDeployData({ ...Coin })),
				send(from, undefined, encodeDeployData({ ...Vault, args: [coin] })),
			]
			for (const user of users)
				pending.push(
					send(from, coin, call(Coin, 'mint', [user, amount])),
					send(user, coin, call(Coin, 'approve', [vault, amount])),
					send(user, vault, call(Vault, 'deposit', [amount])),
				)
			const reads = Promise.all([
				client.readContract({ address: vault, abi: Vault.abi, functionName: 'deposits' }),
				client.readContract({ address: coin, abi: Coin.abi, functionName: 'balanceOf', args: [vault] }),
			])
			const [hashes, [deposits, held]] = await Promise.all([Promise.all(pending), reads])
			await confirm(hashes)
			return { deposits, held }
		},
		route: async (from, pools) => {
			let value = 10n ** 21n
			const hashes = []
			let out = client.readContract({ address: pools[0], abi: Pool.abi, functionName: 'quote', args: [value] })
			for (const [index, to] of pools.entries()) {
				const exact = await out
				hashes.push(send(from, to, call(Pool, 'swap', [value, exact])))
				value = exact
				const next = pools[index + 1]
				if (next) out = client.readContract({ address: next, abi: Pool.abi, functionName: 'quote', args: [value] })
			}
			await confirm(await Promise.all(hashes))
			return value
		},
		balances: (users) => Promise.all(users.map((address) => client.getBalance({ address }))),
	}
}

/** The candidate: each workload is one flight. */
export const flights = (url) => {
	const { flight } = createFlightClient(createHttpClient({ url }))
	return {
		flight,
		setup: (users) =>
			flight((f) => {
				const from = users[0]
				const coin = f.deploy({ from, ...Coin })
				const vault = f.deploy({ from, ...Vault, args: [coin] })
				for (const user of users) {
					f.write({ from, address: coin, abi: Coin.abi, functionName: 'mint', args: [user, amount] })
					f.write({ from: user, address: coin, abi: Coin.abi, functionName: 'approve', args: [vault, amount] })
					f.write({ from: user, address: vault, abi: Vault.abi, functionName: 'deposit', args: [amount] })
				}
				return {
					deposits: f.read({ address: vault, abi: Vault.abi, functionName: 'deposits' }),
					held: f.read({ address: coin, abi: Coin.abi, functionName: 'balanceOf', args: [vault] }),
				}
			}),
		route: (from, pools) =>
			flight((f) => {
				let value = 10n ** 21n
				for (const address of pools) {
					const out = f.read({ address, abi: Pool.abi, functionName: 'quote', args: [value] })
					f.write({ from, address, abi: Pool.abi, functionName: 'swap', args: [value, out] })
					value = out
				}
				return value
			}),
		balances: async (users) =>
			(await flight((f) => users.map((address) => f.request('eth_getBalance', [address, 'latest'])))).map(BigInt),
	}
}

/** Deploy pools for one sample over the undelayed port. */
export const deployPools = async (url, from, count) => {
	const { client } = today(url)
	const pools = []
	for (let index = 0; index < count; index++) pools.push((await client.tevm.deploy({ from, ...Pool })).createdAddress)
	return pools
}
export const addresses = (count) => Array.from({ length: count }, (_, index) => toHex(index + 0x1000, { size: 20 }))
