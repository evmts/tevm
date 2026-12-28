import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createMemoryClient } from '@tevm/memory-client'
import { type Abi, encodeDeployData, encodeFunctionData, type Hex, toHex } from 'viem'
import { compileSolidity } from '../compileSolidity.js'

const compile = (contractName: string, file = 'Reverts.sol') => {
	const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
	const { abi, bytecode } = compileSolidity({ source, contractName }) as unknown as { abi: Abi; bytecode: Hex }
	return { abi, bytecode }
}
export const contracts = {
	Vault: compile('Vault'),
	Router: compile('Router'),
	Proxy: compile('Proxy'),
	OldToken: compile('OldToken', 'OldToken.sol'),
	Probe: compile('Probe', 'Probe.sol'),
}

type Reply = { status?: number; body?: unknown } | undefined
export type Intercept = (method: string, params: unknown[], result: () => Promise<unknown>) => Promise<Reply> | Reply

/** A real local chain behind HTTP. `intercept` replaces single replies, for tests of a failing endpoint. */
export const startUpstream = async () => {
	const client = createMemoryClient({ mining: { auto: false } })
	await client.tevmReady()
	// biome-ignore lint/suspicious/noExplicitAny: a JSON-RPC result has no static type.
	const rpc = (method: string, params: unknown[] = []): Promise<any> =>
		client.transport.tevm.request({ method, params } as never)
	// Most public endpoints do not trace transactions, so tests turn that on.
	const state: {
		intercept?: Intercept | undefined
		requests: string[]
		traces: boolean
		batches: number[]
		batchLimit: number
	} = {
		requests: [],
		traces: false,
		batches: [],
		batchLimit: 1_000,
	}
	const server = createServer(async (request, response) => {
		let text = ''
		for await (const chunk of request) text += chunk
		const content = JSON.parse(text)
		const calls: Array<{ id: number; method: string; params: unknown[] }> = [content].flat()
		if (state.batchLimit < calls.length) {
			response.writeHead(400, { 'content-type': 'application/json' })
			response.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'batch too large' } }))
			return
		}
		state.batches.push(calls.length)
		let status = 200
		const answers = await Promise.all(
			calls.map(async ({ id, method, params }) => {
				state.requests.push(method)
				const run = () => rpc(method, params)
				const custom =
					method === 'debug_traceTransaction' && !state.traces
						? { body: { error: { code: -32601, message: 'Method not found' } } }
						: await state.intercept?.(method, params, run)
				if (custom?.status) status = custom.status
				const body =
					custom?.body ??
					(await run().then(
						(result) => ({ result }),
						(error) => ({ error: { code: error.code ?? -32000, message: error.message } }),
					))
				return { jsonrpc: '2.0', id, ...(body as object) }
			}),
		)
		response.writeHead(status, { 'content-type': 'application/json' })
		response.end(JSON.stringify(Array.isArray(content) ? answers : answers[0]))
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	const [sender, other] = (await rpc('eth_accounts')) as [Hex, Hex]
	const send = async (transaction: {
		from?: Hex
		to?: Hex
		data?: Hex
		value?: bigint
		gas?: bigint
		gasPrice?: bigint
	}) =>
		(await rpc('eth_sendTransaction', [
			{
				from: transaction.from ?? sender,
				...(transaction.to ? { to: transaction.to } : {}),
				data: transaction.data ?? '0x',
				value: toHex(transaction.value ?? 0n),
				gas: toHex(transaction.gas ?? 1_000_000n),
				gasPrice: toHex(transaction.gasPrice ?? 3_000_000_000n),
			},
		])) as Hex
	const mine = () => rpc('evm_mine')
	const receipt = (hash: Hex) => rpc('eth_getTransactionReceipt', [hash])
	const deploy = async (name: keyof typeof contracts, args: unknown[] = []) => {
		const { abi, bytecode } = contracts[name]
		const hash = await send({ data: encodeDeployData({ abi, bytecode, args } as never), gas: 3_000_000n })
		await mine()
		return (await receipt(hash)).contractAddress as Hex
	}
	const vault = await deploy('Vault')
	const router = await deploy('Router')
	const proxy = await deploy('Proxy', [vault])
	return {
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v2/secret-api-key-123`,
		state,
		client,
		rpc,
		sender,
		other,
		vault,
		router,
		proxy,
		send,
		mine,
		deploy,
		receipt,
		/** Sends one call, mines it alone and returns its hash. */
		fail: async (to: Hex, data: Hex, options: { gas?: bigint; value?: bigint } = {}) => {
			const hash = await send({ to, data, ...options })
			await mine()
			return hash
		},
		encode: (name: keyof typeof contracts, functionName: string, args: unknown[] = []) =>
			encodeFunctionData({ abi: contracts[name].abi, functionName, args } as never) as Hex,
		close: async () => {
			await new Promise((resolve) => server.close(resolve))
			await client.tevmClose()
		},
	}
}
