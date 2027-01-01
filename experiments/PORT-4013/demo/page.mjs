import { createWasmBackend } from '@evmts/zevm/browser'
import { encodeFunctionData } from 'viem'
import { createSpeculativeForkBackend } from '../src/createSpeculativeForkBackend.mjs'

/** Open a cold fork in this tab, answer one question, and report how long the person waited. */
export async function ask(up, candidate) {
	const { chainId, blockNumber, url, addresses, abis } = up
	const fork = { url, blockNumber }
	const wasm = await WebAssembly.compileStreaming(fetch('/zevm.wasm'))
	const begun = performance.now()
	const connect = (fetcher) => createWasmBackend({ wasm, chainId, fork, ...(fetcher && { fetch: fetcher }) })
	const backend = candidate ? await createSpeculativeForkBackend({ connect, fork, chainId }) : await connect()
	const data = encodeFunctionData({ abi: abis.Portfolio, functionName: 'value', args: [addresses.user] })
	const text = await backend.rpc(
		JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'eth_call',
			params: [{ to: addresses.portfolio, data }, 'latest'],
		}),
	)
	const ms = performance.now() - begun
	await backend.close()
	return { ms: Math.round(ms), result: JSON.parse(text).result }
}
globalThis.ask = ask
