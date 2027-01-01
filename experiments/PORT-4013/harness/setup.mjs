import { fork as spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { encodeDeployData, encodeFunctionData, keccak256, encodeAbiParameters } from 'viem'
import { createSpeculativeForkBackend } from '../src/createSpeculativeForkBackend.mjs'
import { wasmEngine } from '../src/connect.mjs'

// The TEVM host under test. Point TEVM_HOST at a build of `packages/node`.
export const { createZevmEngine } = await import(process.env.TEVM_HOST ?? '@tevm/node')
const wasm = await WebAssembly.compile(await readFile(new URL(import.meta.resolve('@evmts/zevm/zevm.wasm'))))

export async function startUpstream() {
	const child = spawn(new URL('./upstream.mjs', import.meta.url))
	const info = await new Promise((resolve, reject) => {
		child.once('message', resolve)
		child.once('exit', (code) => reject(new Error(`upstream exited with ${code}`)))
	})
	const defaults = { rtt: 0, jitter: 0, batch: true, proof: true, accessList: true, failEvery: 0 }
	return {
		...info,
		/** Apply upstream conditions and return the counters collected since the last call. */
		control: async (config = {}) =>
			(await fetch(`${info.url}control`, { method: 'POST', body: JSON.stringify({ ...defaults, ...config }) })).json(),
		stop: () => child.disconnect(),
	}
}

/** Every way to open the same fork. All go through TEVM's real `createZevmEngine`. */
export const openers = (up) => {
	const { chainId, blockNumber, url } = up
	const fork = { url, blockNumber }
	const layered = async (extra) => {
		const backend = await createSpeculativeForkBackend({
			connect: wasmEngine({ wasm, chainId, fork }),
			fork,
			chainId,
			...extra,
		})
		return Object.assign(createZevmEngine({ backend }), { backend })
	}
	return {
		'original-native': async () => createZevmEngine({ chainId, fork }),
		'original-wasm': async () => createZevmEngine({ wasm, chainId, fork }),
		'access-list': () => layered({ strategy: 'accessList' }),
		speculative: () => layered({ strategy: 'speculate' }),
		hybrid: (extra) => layered({ strategy: 'hybrid', ...extra }),
	}
}

const errorOf = (error) => ({ code: error.code, message: error.shortMessage ?? error.message, data: error.data })
const attempt = (promise) =>
	promise.then(
		(result) => ({ result }),
		(error) => ({ error: errorOf(error) }),
	)

/** Deterministic user tasks. Each returns a JSON-comparable outcome. */
export const tasks = (up) => {
	const { addresses: a, abis, localAgent } = up
	const call = (engine, abi, to, functionName, args = [], from) =>
		attempt(
			engine.request({
				method: 'eth_call',
				params: [
					{ to, data: encodeFunctionData({ abi: abis[abi], functionName, args }), ...(from && { from }) },
					'latest',
				],
			}),
		)
	const swap = (min) => encodeFunctionData({ abi: abis.Router, functionName: 'swap', args: [900_000_000n, min] })
	return {
		portfolio: (e) => call(e, 'Portfolio', a.portfolio, 'value', [a.user]),
		'swap-simulate': (e) => call(e, 'Router', a.router, 'swap', [900_000_000n, 1n], a.user),
		'swap-send': async (e) => {
			const hash = await e.request({
				method: 'eth_sendTransaction',
				params: [{ from: a.user, to: a.router, data: swap(1n), gas: '0x4c4b40' }],
			})
			const { status, gasUsed, logs } = await e.request({ method: 'eth_getTransactionReceipt', params: [hash] })
			return { status, gasUsed, logs, after: await call(e, 'TokenLogic', a.tokens[16], 'balanceOf', [a.user]) }
		},
		// Contract and balance exist only on the fork: the upstream cannot list these keys.
		'local-agent': async (e) => {
			const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a.user, 0n]))
			await e.request({ method: 'anvil_setStorageAt', params: [a.tokens[3], slot, `0x${'0'.repeat(56)}3b9aca00`] })
			const hash = await e.request({
				method: 'eth_sendTransaction',
				params: [
					{
						from: a.user,
						gas: '0x4c4b40',
						data: encodeDeployData({ abi: abis.LocalAgent, bytecode: localAgent, args: [a.portfolio, a.router] }),
					},
				],
			})
			const { contractAddress } = await e.request({ method: 'eth_getTransactionReceipt', params: [hash] })
			return call(e, 'LocalAgent', contractAddress, 'plan', [a.user])
		},
		'swap-revert': (e) => call(e, 'Router', a.router, 'swap', [900_000_000n, 10n ** 18n], a.user),
		'pointer-chase': (e) => call(e, 'Chain', a.chain, 'walk'),
		'unknown-branch': (e) => call(e, 'Fork', a.fork, 'read'),
		compute: (e) => call(e, 'Compute', a.compute, 'spin', [20_000n]),
	}
}
