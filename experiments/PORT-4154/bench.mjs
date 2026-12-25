/**
 * Time to bring N contract reads up to date after each block, on one real ZEVM node.
 *
 *   node bench.mjs [reads=5000] [rounds=15]
 *
 * Paths, all given the same `createContract` read actions and the same chain state:
 *   today      client.tevmContract(action) for each read
 *   multicall  viem multicall through Multicall3
 *   poll       pre-encoded Multicall3 calls, results compared as bytes: the best general polling found
 *   packed     a contract written for this one call shape, one word in and one word out: a lower bound for polling
 *   live       createLiveReads
 * The path order rotates each round. Any result that differs between paths ends the run with status 1.
 */
import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { createWorld, holder, seedHolders } from './fixtures/createWorld.mjs'
import { createBatchReader } from './src/createBatchReader.js'
import { createLiveReads } from './src/createLiveReads.js'

const N = Number(process.argv[2] ?? 5000)
const ROUNDS = Number(process.argv[3] ?? 15)
const world = await createWorld()
await seedHolders(world, N)
const { token, vault, books, traffic, client, multicallAddress } = world

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
const each = (fn) => Array.from({ length: N }, (_, i) => fn(holder(i), i))
/** Every scenario calls functions of the form `f(one word) returns (uint256)`, which the packed reader needs. */
const packedRequests = (calls, batchSize) => {
	const groups = Map.groupBy(
		calls.map((c, i) => ({ ...c, i })),
		(c) => c.to + c.data.slice(0, 10),
	)
	if (groups.size > 1) return undefined
	const out = []
	for (let i = 0; i < calls.length; i += batchSize) {
		const data = `0x${calls[0].to.slice(2).padStart(64, '0')}${calls[0].data.slice(2, 10).padEnd(64, '0')}${calls
			.slice(i, i + batchSize)
			.map((c) => c.data.slice(10))
			.join('')}`
		out.push([{ from: world.packedAddress, to: world.packedAddress, data }, 'latest'])
	}
	return out
}
let salt = 0
const transfers = async (count) => {
	for (let i = 0; i < count; i++) await world.write(token.write.mint(holder((salt += 7919) % N), 1n))
}

const BOOKS = Math.ceil(N / 50)
for (let b = 0; b < BOOKS; b++) await world.write(books.write.fill(BigInt(b), BigInt(b % 40)))
const quotes = Array.from({ length: N }, (_, i) =>
	books.read.quote((BigInt(Math.floor(i / 50)) << 128n) | BigInt(1 + (i % 50) * 32)),
)
const moveBooks = async (count) => {
	for (let i = 0; i < count; i++) {
		const book = BigInt((salt += 7919) % BOOKS)
		await world.write(books.write.setLevel(book, BigInt(salt % 8), BigInt(900 + (salt % 300)), 60n))
	}
}

const scenarios = {
	'balances, 10 balances change per refresh': [each((h) => token.read.balanceOf(h)), () => transfers(10)],
	'vault assets, 10 unrelated balances change': [each((h) => vault.read.assetsOf(h)), () => transfers(10)],
	'order book quotes, 50 per book, 2 books change': [quotes, () => moveBooks(2), 100],
	'half and half, 10 balances change': [
		each((h, i) => (i % 2 ? token.read.balanceOf(h) : vault.read.assetsOf(h))),
		() => transfers(10),
	],
	'adverse: a shared slot changes every refresh': [
		each((h) => vault.read.assetsOf(h)),
		() => world.write(token.write.mint(vault.address, 1_000_000n)),
	],
	'adverse: every read uses the clock': [each((h) => vault.read.pending(h)), () => world.rpc('evm_mine')],
}

let failed = false
console.log(`node ${process.version}, ${N} reads, ${ROUNDS} refreshes, median [p10 to p90] ms`)
for (const [name, [reads, advance, batchSize = 500]] of Object.entries(scenarios)) {
	const encoded = reads.map((r) => ({ to: r.address, data: encodeFunctionData(r) }))
	const runBatch = createBatchReader({ request: client.request, multicallAddress, batchSize })
	const live = createLiveReads({ client, reads, multicallAddress, batchSize })
	const warmStart = performance.now()
	await live.warm()
	const warmMs = performance.now() - warmStart

	const seen = { today: [], multicall: [], poll: [], packed: [] }
	const packedCalls = packedRequests(encoded, batchSize)
	const pollRaw = []
	const packedRaw = []
	const paths = {
		today: async () => {
			const results = await Promise.all(reads.map((r) => world.node.tevmContract(r)))
			results.forEach((r, i) => {
				seen.today[i] = r.data
			})
		},
		multicall: async () => {
			const results = await world.node.multicall({ contracts: reads, multicallAddress, batchSize: batchSize * 130 })
			results.forEach((r, i) => {
				seen.multicall[i] = r.result
			})
		},
		poll: async () => {
			const results = await runBatch(encoded)
			results.forEach((r, i) => {
				if (r.returnData === pollRaw[i]) return
				pollRaw[i] = r.returnData
				seen.poll[i] = decodeFunctionResult({ ...reads[i], data: r.returnData })
			})
		},
		packed: async () => {
			const results = await Promise.all(packedCalls.map((params) => client.request({ method: 'eth_call', params })))
			let i = 0
			for (const raw of results)
				for (let at = 2; at < raw.length; at += 64, i++) {
					const text = raw.slice(at, at + 64)
					if (text === packedRaw[i]) continue
					packedRaw[i] = text
					seen.packed[i] = BigInt(`0x${text}`)
				}
		},
		live: () => live.refresh(),
	}
	const names = Object.keys(paths).filter((n) => n !== 'packed' || packedCalls)
	for (const path of names) await paths[path]()
	const times = Object.fromEntries(names.map((n) => [n, []]))
	const wire = {}
	for (let round = 0; round < ROUNDS; round++) {
		await advance()
		for (let k = 0; k < names.length; k++) {
			const path = names[(k + round) % names.length]
			const start = performance.now()
			await paths[path]()
			times[path].push(performance.now() - start)
		}
		for (let i = 0; i < N; i++) {
			const value = live.get(i).value
			if (typeof value !== 'bigint' || names.some((n) => n !== 'live' && seen[n][i] !== value)) {
				console.error(`MISMATCH in "${name}" round ${round} read ${i}`)
				failed = true
				break
			}
		}
	}
	console.log(`\n${name}`)
	const median = {}
	for (const path of names) {
		const sorted = times[path].sort((a, b) => a - b)
		median[path] = quantile(sorted, 0.5)
		console.log(
			`  ${path.padEnd(10)}${median[path].toFixed(1).padStart(8)}  [${quantile(sorted, 0.1).toFixed(1)} to ${quantile(sorted, 0.9).toFixed(1)}]`,
		)
	}
	const stats = JSON.stringify(live.stats())
	// One more refresh, untimed, to count traffic.
	await advance()
	for (const path of names) {
		if (path === 'today' || path === 'multicall') continue // these do not go through the counting client
		Object.assign(traffic, { on: true, requests: 0, bytes: 0 })
		await paths[path]()
		traffic.on = false
		wire[path] = `${path} ${traffic.requests} requests, ${(traffic.bytes / 1024).toFixed(0)} KiB`
	}
	const saved = median.poll - median.live
	console.log(
		`  live vs poll ${(median.poll / median.live).toFixed(2)}x, live vs today ${(median.today / median.live).toFixed(2)}x${
			median.packed ? `, live vs packed ${(median.packed / median.live).toFixed(2)}x` : ''
		}`,
	)
	console.log(`  JSON for one refresh: ${Object.values(wire).join('; ')}`)
	console.log(
		`  warm-up ${warmMs.toFixed(0)} ms${saved > 0 ? `, repaid against poll after ${Math.ceil(warmMs / saved)} refreshes` : ''}; ${stats}`,
	)
}
await world.node.tevmClose()
process.exitCode = failed ? 1 : 0
