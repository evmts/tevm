import { fork } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createWasmBackend } from '@evmts/zevm/browser'
import solc from 'solc'
import { createWalletClient, encodeAbiParameters, encodeDeployData, encodeFunctionData, http, keccak256, maxUint256, toHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'
import { speculationExtension } from '../src/speculationExtension.js'

const source = fs.readFileSync(new URL('./Market.sol', import.meta.url), 'utf8')
const output = JSON.parse(
	solc.compile(
		JSON.stringify({
			language: 'Solidity',
			sources: { 'Market.sol': { content: source } },
			settings: {
				evmVersion: 'cancun',
				optimizer: { enabled: true },
				outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
			},
		}),
	),
)
const compiled = output.contracts['Market.sol']
export const tokenAbi = compiled.Token.abi
export const poolAbi = compiled.Pool.abi
export const contractAbi = compiled
const E18 = 10n ** 18n
const wasm = await WebAssembly.compile(fs.readFileSync(fileURLToPath(import.meta.resolve('@evmts/zevm/zevm.wasm'))))

// Disposable fixture key: it exists only on the in-process test chain.
export const account = privateKeyToAccount(toHex(4126n, { size: 32 }))
export const other = '0x00000000000000000000000000000000000a11ce'

/** Start an isolated upstream with one pool, a funded user and `extraTokens` more tokens. */
export async function startMarket({ extraTokens = 0 } = {}) {
	const child = fork(fileURLToPath(new URL('./chain.mjs', import.meta.url)))
	const { port } = await new Promise((resolve) => child.once('message', resolve))
	const url = `http://127.0.0.1:${port}/`
	const oracle = async (method, params = []) => {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'x-oracle': '1' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
		})
		const { result, error } = await response.json()
		if (error) throw Object.assign(new Error(error.message), error)
		return result
	}
	const [dev] = await oracle('eth_accounts')
	const send = async (transaction) => {
		const hash = await oracle('eth_sendTransaction', [{ from: dev, gas: toHex(5_000_000), ...transaction }])
		return oracle('eth_getTransactionReceipt', [hash])
	}
	const deploy = async (name, args) =>
		(
			await send({
				data: encodeDeployData({ abi: compiled[name].abi, bytecode: `0x${compiled[name].evm.bytecode.object}`, args }),
			})
		).contractAddress
	const exec = (to, abi, functionName, args = [], from = dev) =>
		send({ to, from, data: encodeFunctionData({ abi, functionName, args }) })
	const a = await deploy('Token', [])
	const b = await deploy('Token', [])
	const pool = await deploy('Pool', [a, b])
	await oracle('anvil_setBalance', [account.address, toHex(100n * E18)])
	await exec(a, tokenAbi, 'mint', [pool, 1_000_000n * E18])
	await exec(b, tokenAbi, 'mint', [pool, 2_000_000n * E18])
	await exec(pool, poolAbi, 'sync')
	await exec(a, tokenAbi, 'mint', [account.address, 100_000n * E18])
	// The dev account plays every other trader.
	await exec(a, tokenAbi, 'mint', [dev, 10_000_000n * E18])
	await exec(a, tokenAbi, 'approve', [pool, maxUint256])
	const tokens = []
	for (let i = 0; i < extraTokens; i++) tokens.push(await deploy('Token', []))
	for (const token of tokens) await exec(token, tokenAbi, 'mint', [account.address, 5n * E18])
	await oracle('evm_setAutomine', [false])
	// Accept market-priced transactions rather than the test node's 2 gwei floor.
	await oracle('anvil_setMinGasPrice', ['0x0'])

	const market = {
		url,
		oracle,
		dev,
		a,
		b,
		pool,
		tokens,
		exec,
		mine: () => oracle('evm_mine'),
		/** Queue another trader's transaction with a tip that lands before or after the user's. */
		queueOther: (to, abi, functionName, args, tip = 5_000_000_000n) =>
			oracle('eth_sendTransaction', [
				{
					from: dev,
					to,
					gas: toHex(1_000_000),
					data: encodeFunctionData({ abi, functionName, args }),
					gasPrice: toHex(tip + 1_000_000_000n),
				},
			]),
		/** Change a token balance directly: the test node's pool cannot hold hundreds of transactions from one sender. */
		setBalance: (token, amount) =>
			oracle('anvil_setStorageAt', [
				token,
				keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [account.address, 0n])),
				toHex(amount, { size: 32 }),
			]),
		wallet: () => createWalletClient({ account, chain: foundry, transport: http(url, { batch: true, retryCount: 0 }) }),
		client: (options = {}, wallet = market.wallet()) =>
			wallet.extend(speculationExtension({ createBackend: createWasmBackend, wasm, ...options })),
		quote: (amount, aForB = true) => ({ address: pool, abi: poolAbi, functionName: 'quote', args: [aForB, amount] }),
		balance: (token, owner = account.address) => ({ address: token, abi: tokenAbi, functionName: 'balanceOf', args: [owner] }),
		approve: (amount = maxUint256) => ({ address: a, abi: tokenAbi, functionName: 'approve', args: [pool, amount] }),
		swap: (amount, minOut = 0n) => ({
			address: pool,
			abi: [...poolAbi, ...tokenAbi.filter((item) => item.type === 'error')],
			functionName: 'swap',
			args: [true, amount, minOut],
		}),
		stop: () => child.disconnect(),
	}
	return market
}
export { E18 }
