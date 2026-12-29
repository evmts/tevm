import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Address, type Hash, type Hex, numberToHex, parseEther } from 'viem'
import { describe, expect, it } from 'vitest'
import { createFullClient } from './createFullClient.js'

const sender = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266'
const recipient = '0x00000000000000000000000000000000000000bb'
// Every call adds one to slot 0, then emits LOG1 with topic 0x2a and the new value.
const runtime = '60016000540180600055600052602a60206000a100'
const initcode: Hex = `0x6015600c60003960156000f3${runtime}`

type FullClient = ReturnType<typeof createFullClient>

/** Read the chain as an application would after a restart: every block, state at every height, and every transaction. */
const readChain = async (client: FullClient, contract: Address, hashes: readonly Hash[]) => {
	const head = await client.getBlockNumber()
	const heights = Array.from({ length: Number(head) + 1 }, (_, number) => BigInt(number))
	return {
		head,
		blocks: await Promise.all(
			heights.map((blockNumber) => client.getBlock({ blockNumber, includeTransactions: true })),
		),
		state: await Promise.all(
			heights.map(async (blockNumber) => ({
				balance: await client.getBalance({ address: recipient, blockNumber }),
				code: await client.getCode({ address: contract, blockNumber }),
				counter: await client.getStorageAt({ address: contract, slot: '0x0', blockNumber }),
				nonce: await client.getTransactionCount({ address: sender, blockNumber }),
			})),
		),
		transactions: await Promise.all(hashes.map((hash) => client.getTransaction({ hash }))),
		receipts: await Promise.all(hashes.map((hash) => client.getTransactionReceipt({ hash }))),
		logs: await client.getLogs({ address: contract, fromBlock: 0n, toBlock: head }),
	}
}

describe('createFullClient persistence', () => {
	it.each(['flat_lsm', 'legacy_disk'] as const)(
		'keeps blocks, state history, transactions, receipts and logs across %s reopens',
		async (storageEngine) => {
			const datadir = await mkdtemp(join(tmpdir(), 'tevm-full-client-'))
			let client = createFullClient({ datadir, storageEngine, cacheMb: 16 })
			try {
				const hashes: Hash[] = []
				const send = async (request: { to?: Address; data?: Hex; value?: bigint }) => {
					const hash = await client.sendTransaction({ account: sender, chain: null, gas: 1_000_000n, ...request })
					hashes.push(hash)
					return hash
				}
				const deployment = await send({ data: initcode })
				await client.tevmMine()
				const contract = (await client.getTransactionReceipt({ hash: deployment })).contractAddress
				if (!contract) throw new Error('The deployment receipt has no contract address')

				for (let session = 1; session <= 3; session++) {
					await send({ to: contract })
					await send({ to: recipient, value: parseEther('1') })
					await client.tevmMine()

					const before = await readChain(client, contract, hashes)
					expect(before.logs).toHaveLength(session)
					expect(before.receipts.every(({ status }) => status === 'success')).toBe(true)
					expect(before.state.at(-1)?.balance).toBe(parseEther(String(session)))

					await client.tevmClose()
					client = createFullClient({ datadir, storageEngine, cacheMb: 16 })
					expect(await readChain(client, contract, hashes)).toEqual(before)
				}
			} finally {
				await client.tevmClose()
				await rm(datadir, { recursive: true, force: true })
			}
		},
	)

	it.each(['flat_lsm', 'legacy_disk'] as const)(
		'keeps mined blocks when a %s process dies before it closes the client',
		async (storageEngine) => {
			const root = await mkdtemp(join(tmpdir(), 'tevm-full-client-'))
			const client = createFullClient({ datadir: join(root, 'live'), storageEngine, cacheMb: 16 })
			let survivor: FullClient | undefined
			try {
				const deployment = await client.sendTransaction({
					account: sender,
					chain: null,
					gas: 1_000_000n,
					data: initcode,
				})
				await client.tevmMine()
				const contract = (await client.getTransactionReceipt({ hash: deployment })).contractAddress
				if (!contract) throw new Error('The deployment receipt has no contract address')
				const before = await readChain(client, contract, [deployment])

				// The files on disk while the client is open are what a killed process leaves behind.
				await cp(join(root, 'live'), join(root, 'killed'), { recursive: true })
				survivor = createFullClient({ datadir: join(root, 'killed'), storageEngine, cacheMb: 16 })
				expect(await readChain(survivor, contract, [deployment])).toEqual(before)
			} finally {
				await survivor?.tevmClose()
				await client.tevmClose()
				await rm(root, { recursive: true, force: true })
			}
		},
	)

	it.each(['flat_lsm', 'legacy_disk'] as const)(
		'keeps dev state overrides and the traces that ran on them across a %s reopen',
		async (storageEngine) => {
			const datadir = await mkdtemp(join(tmpdir(), 'tevm-full-client-'))
			let client = createFullClient({ datadir, storageEngine, cacheMb: 16 })
			try {
				// Returns slot 0, so the trace output shows the value the block ran on.
				await client.setCode({ address: recipient, bytecode: '0x60005460005260206000f3' })
				await client.setStorageAt({ address: recipient, index: 0, value: numberToHex(0x63, { size: 32 }) })
				const hash = await client.sendTransaction({ account: sender, chain: null, gas: 1_000_000n, to: recipient })
				await client.tevmMine()
				await client.setStorageAt({ address: recipient, index: 0, value: numberToHex(0x64, { size: 32 }) })

				const read = async () => ({
					atHead: await client.getStorageAt({ address: recipient, slot: '0x0' }),
					trace: await client.request({
						method: 'debug_traceTransaction',
						params: [hash, { tracer: 'callTracer' }],
					} as never),
				})
				const before = await read()
				expect(before).toEqual({
					atHead: numberToHex(0x64, { size: 32 }),
					trace: expect.objectContaining({ output: numberToHex(0x63, { size: 32 }) }),
				})

				await client.tevmClose()
				client = createFullClient({ datadir, storageEngine, cacheMb: 16 })
				expect(await read()).toEqual(before)
			} finally {
				await client.tevmClose()
				await rm(datadir, { recursive: true, force: true })
			}
		},
	)
})
