// Original @tevm/viem over HTTP, the best use of its current stack, and the local replica on identical chains.
// node bench/compare.mjs [--quick]
import { encodeFunctionData } from 'viem'
import { waitForTransactionReceipt, writeContract } from 'viem/actions'
import { account, E18, startMarket } from '../fixtures/setup.mjs'
import { loadOriginal } from './loadOriginal.mjs'

const quick = process.argv.includes('--quick')
const RUNS = quick ? 2 : 5
const { tevmViemExtension } = await loadOriginal()
const sorted = (values) => [...values].sort((a, b) => a - b)
const quantile = (values, q) => sorted(values)[Math.min(values.length - 1, Math.floor(values.length * q))]
const median = (values) => quantile(values, 0.5)
const ms = (value) => Number(value.toFixed(2))
const timed = async (work) => {
	const start = performance.now()
	const value = await work()
	return [performance.now() - start, value]
}
const report = (section, rows) => {
	console.log(`\n## ${section}`)
	console.table(rows)
}
const toSimulated = (call) => ({
	from: account.address,
	to: call.address,
	abi: call.abi,
	functionName: call.functionName,
	args: call.args,
})

async function pendingQuotes(rtt) {
	const samples = { original: [], simulate: [], replica: [] }
	const wrong = { original: 0, simulate: 0, replica: 0 }
	const requests = { original: 0, simulate: 0, replica: 0 }
	let error = 0
	const count = quick ? 20 : 60
	for (let run = 0; run < RUNS; run++) {
		const market = await startMarket()
		const original = market.wallet().extend(tevmViemExtension())
		const client = market.client()
		const pending = [market.approve(), market.swap(25_000n * E18)]
		const quotes = Array.from({ length: count }, (_, i) => market.quote(BigInt(i + 1) * 10n * E18))
		await client.speculation.sync([...pending.map((call) => ({ ...call, from: account.address })), quotes[0]])
		for (const call of pending) await (await client.speculation.write(call)).hash
		await market.oracle('x_latency', [rtt])
		const answers = {}
		const measure = async (name, ask) => {
			await market.oracle('x_stats')
			answers[name] = []
			for (const quote of quotes) {
				const [elapsed, value] = await timed(() => ask(quote))
				samples[name].push(elapsed)
				answers[name].push(value)
			}
			requests[name] += (await market.oracle('x_stats')).http
		}
		await measure('original', async (quote) => (await original.tevmContract(quote)).data)
		await measure('simulate', async (quote) => {
			const { calls } = await original.tevmSimulate({ calls: [...pending, quote].map(toSimulated), trace: false })
			return calls[2].result
		})
		await measure('replica', (quote) => client.speculation.read(quote))
		// Ground truth: mine exactly those transactions, then ask the node.
		await market.mine()
		await market.oracle('x_latency', [0])
		for (const [index, quote] of quotes.entries()) {
			const expected = (await original.tevmContract(quote)).data
			for (const name of Object.keys(answers)) if (answers[name][index] !== expected) wrong[name]++
			error = Math.max(error, Math.abs(Number(((answers.original[index] - expected) * 1_000_000n) / expected) / 10_000))
		}
		await client.speculation.close()
		market.stop()
	}
	return Object.keys(samples).map((name) => ({
		rttMs: rtt,
		design: name,
		p50Ms: ms(median(samples[name])),
		p99Ms: ms(quantile(samples[name], 0.99)),
		within16ms: `${ms((100 * samples[name].filter((value) => value < 16).length) / samples[name].length)}%`,
		wrong: `${wrong[name]}/${samples[name].length}`,
		worstErrorPct: name === 'original' ? ms(error) : wrong[name] ? 'nonzero' : 0,
		httpPerQuote: ms(requests[name] / samples[name].length),
	}))
}

async function dependentWrites(rtt) {
	const rows = []
	const amount = 1000n * E18
	{
		// Negative control: the obvious approach, sending the swap before the approval is mined.
		const market = await startMarket()
		const wallet = market.wallet()
		await writeContract(wallet, market.approve())
		const outcome = await writeContract(wallet, market.swap(amount)).then(
			() => 'accepted',
			(error) => `refused: ${error.shortMessage.split('\n')[0]}`,
		)
		rows.push({
			rttMs: rtt,
			design: 'original, no waiting',
			blocks: '-',
			toBothSentMs: '-',
			predictionMs: '-',
			outcome,
		})
		market.stop()
	}
	const designs = {
		// Mining is instant here, so this excludes block time and favours the original.
		'original, wait for receipt': async (market) => {
			const wallet = market.wallet()
			const hash = await writeContract(wallet, market.approve())
			await market.mine()
			await waitForTransactionReceipt(wallet, { hash, pollingInterval: 1 })
			return { sent: writeContract(wallet, market.swap(amount)) }
		},
		'simulate, explicit gas': async (market) => {
			const wallet = market.wallet().extend(tevmViemExtension())
			const start = performance.now()
			const calls = [market.approve(), market.swap(amount)]
			const [simulated, nonce, block] = await Promise.all([
				wallet.tevmSimulate({ calls: calls.map(toSimulated), trace: false }),
				wallet.request({ method: 'eth_getTransactionCount', params: [account.address, 'latest'] }),
				wallet.request({ method: 'eth_getBlockByNumber', params: ['latest', false] }),
			])
			const predictionMs = performance.now() - start
			const fees = {
				maxPriorityFeePerGas: 1_000_000_000n,
				maxFeePerGas: BigInt(block.baseFeePerGas) * 2n + 1_000_000_000n,
			}
			const sent = Promise.all(
				calls.map(({ address, ...call }, index) =>
					wallet.sendTransaction({
						to: address,
						data: encodeFunctionData(call),
						nonce: Number(nonce) + index,
						gas: simulated.calls[index].gasUsed * 2n,
						type: 'eip1559',
						...fees,
					}),
				),
			)
			return { sent, predictionMs }
		},
		replica: async (market, client) => {
			const start = performance.now()
			const approve = await client.speculation.write(market.approve())
			const swap = await client.speculation.write(market.swap(amount))
			return { sent: Promise.all([approve.hash, swap.hash]), predictionMs: performance.now() - start }
		},
	}
	for (const [design, run] of Object.entries(designs)) {
		const total = []
		const prediction = []
		const blocks = []
		for (let i = 0; i < RUNS; i++) {
			const market = await startMarket()
			const client = design === 'replica' ? market.client() : undefined
			const from = account.address
			await client?.speculation.sync([
				{ ...market.approve(), from },
				{ ...market.swap(amount), from },
			])
			const height = Number(await market.oracle('eth_blockNumber'))
			await market.oracle('x_latency', [rtt])
			const [elapsed, { predictionMs }] = await timed(async () => {
				const result = await run(market, client)
				await result.sent
				return result
			})
			total.push(elapsed)
			if (predictionMs !== undefined) prediction.push(predictionMs)
			await market.mine()
			blocks.push(Number(await market.oracle('eth_blockNumber')) - height)
			const nonce = Number(await market.oracle('eth_getTransactionCount', [from, 'latest']))
			if (nonce !== 2) throw new Error(`${design}: expected both transactions mined, nonce is ${nonce}`)
			await client?.speculation.close()
			market.stop()
		}
		rows.push({
			rttMs: rtt,
			design,
			blocks: median(blocks),
			toBothSentMs: ms(median(total)),
			predictionMs: prediction.length ? ms(median(prediction)) : 'none',
			outcome: 'both mined',
		})
	}
	return rows
}

async function dashboard(size, touchedCount, rtt) {
	const market = await startMarket({ extraTokens: size })
	const original = market.wallet().extend(tevmViemExtension())
	const client = market.client()
	const reads = market.tokens.map((token) => market.balance(token))
	await client.speculation.sync(reads)
	const seen = new Map()
	for (const read of reads) await client.speculation.watch(read, ({ value }) => seen.set(read.address, value))
	await market.oracle('x_latency', [rtt])
	let stall = 0
	const designs = {
		original: async () => (await Promise.all(reads.map((read) => original.tevmContract(read)))).map(({ data }) => data),
		simulate: async () =>
			(await original.tevmSimulate({ calls: reads.map(toSimulated), trace: false })).calls.map(({ result }) => result),
		replica: async () => {
			// Keep reading while the block downloads and applies: the view must stay responsive.
			let syncing = true
			const sync = client.speculation.sync().finally(() => (syncing = false))
			while (syncing) {
				stall = Math.max(stall, (await timed(() => client.speculation.read(reads[0])))[0])
				await new Promise((resolve) => setTimeout(resolve, 1))
			}
			await sync
			return reads.map((read) => seen.get(read.address))
		},
	}
	const results = Object.fromEntries(Object.keys(designs).map((name) => [name, { time: [], stats: [], wrong: 0 }]))
	const before = client.speculation.status()
	for (let block = 0; block < RUNS; block++) {
		for (let i = 0; i < touchedCount; i++)
			await market.setBalance(market.tokens[(block * 7 + i) % size], BigInt(block + 1) * E18 + BigInt(i))
		await market.mine()
		const answers = {}
		for (const [name, run] of Object.entries(designs)) {
			await market.oracle('x_stats')
			const [elapsed, values] = await timed(run)
			results[name].time.push(elapsed)
			results[name].stats.push(await market.oracle('x_stats'))
			answers[name] = values
		}
		for (const name of Object.keys(designs))
			results[name].wrong += answers[name].filter((value, index) => value !== answers.original[index]).length
	}
	const status = client.speculation.status()
	await client.speculation.close()
	market.stop()
	return Object.entries(results).map(([design, { time, stats, wrong }]) => ({
		reads: size,
		changed: touchedCount,
		rttMs: rtt,
		design,
		updateMs: ms(median(time)),
		upstreamCalls: median(stats.map(({ calls }) => calls)),
		kBdown: ms(median(stats.map(({ bytesOut }) => bytesOut)) / 1024),
		nodeCpuMs: ms(median(stats.map(({ computeMs }) => computeMs))),
		worstReadMs: design === 'replica' ? ms(stall) : '-',
		readsRun: design === 'replica' ? (status.evaluations - before.evaluations) / RUNS : size,
		wrong,
	}))
}

async function coldStart(rtt) {
	const samples = { original: [], replica: [] }
	for (let run = 0; run < RUNS; run++) {
		const market = await startMarket()
		await market.oracle('x_latency', [rtt])
		const quote = market.quote(E18)
		samples.original.push((await timed(() => market.wallet().extend(tevmViemExtension()).tevmContract(quote)))[0])
		const client = market.client()
		samples.replica.push(
			(
				await timed(async () => {
					await client.speculation.sync([quote])
					await client.speculation.read(quote)
				})
			)[0],
		)
		await client.speculation.close()
		market.stop()
	}
	return Object.entries(samples).map(([design, values]) => ({ rttMs: rtt, design, firstReadMs: ms(median(values)) }))
}

report('Re-quoting with an unmined approve + swap', [...(await pendingQuotes(50)), ...(await pendingQuotes(150))])
report('Approve then swap', [...(await dependentWrites(50)), ...(await dependentWrites(150))])
const rows = []
for (const [size, touched] of quick
	? [
			[50, 1],
			[50, 50],
		]
	: [
			[200, 0],
			[200, 2],
			[200, 200],
			[1000, 10],
		])
	rows.push(...(await dashboard(size, touched, 50)))
report('Refreshing balances after a block', rows)
report('Cold first read, module already compiled', [...(await coldStart(50)), ...(await coldStart(150))])
