import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { account, contractAbi, E18, other, poolAbi, startMarket, tokenAbi } from '../fixtures/setup.mjs'
import { classifyCode } from '../src/classifyCode.js'
import { readLatestState } from '../src/createStateReader.js'
import { SpeculationError } from '../src/speculationExtension.js'

const cleanups = []
after(() => Promise.all(cleanups.map((stop) => stop())))
/** Read directly from the upstream node, bypassing everything under test. */
const truth = async (market, { address, abi, functionName, args }) =>
	decodeFunctionResult({
		abi,
		functionName,
		data: await market.oracle('eth_call', [
			{ to: address, data: encodeFunctionData({ abi, functionName, args }) },
			'latest',
		]),
	})
async function setup(options, prepareWallet = (_wallet) => {}) {
	const market = await startMarket(options)
	const wallet = market.wallet()
	prepareWallet(wallet)
	const client = market.client({}, wallet)
	cleanups.push(async () => {
		await client.speculation.close()
		market.stop()
	})
	await client.speculation.sync()
	return { market, client, spec: client.speculation }
}

test('dependent unmined transactions are predicted exactly and land in one block', async () => {
	const { market, spec } = await setup()
	const quote = market.quote(10n * E18)
	const approve = await spec.write(market.approve())
	const swap = await spec.write(market.swap(1000n * E18))
	await Promise.all([approve.hash, swap.hash])
	const predicted = [await spec.read(quote), await spec.read(market.balance(market.b))]
	assert.notEqual(predicted[0], await truth(market, quote), 'upstream has not mined the swap yet')
	await market.mine()
	assert.deepEqual(predicted, [await truth(market, quote), await truth(market, market.balance(market.b))])
	await spec.sync()
	const results = await Promise.all([approve.settled, swap.settled])
	assert.deepEqual(
		results.map(({ status, matched }) => [status, matched]),
		[
			['success', true],
			['success', true],
		],
	)
	assert.equal(results[0].receipt.blockNumber, results[1].receipt.blockNumber)
	assert.equal(results[1].receipt.gasUsed, `0x${swap.prediction.gasUsed.toString(16)}`)
	assert.equal(spec.status().pending.length, 0)
	assert.equal(await spec.read(quote), predicted[0])
})

test('a doomed transaction is rejected with its decoded reason and never broadcast', async () => {
	const { market, spec } = await setup()
	await market.oracle('x_stats')
	await assert.rejects(spec.write(market.swap(E18)), (error) => {
		assert(error instanceof SpeculationError)
		assert.equal(error.errorName, 'Insufficient')
		assert.deepEqual(error.args, [0n, E18])
		return true
	})
	const { methods } = await market.oracle('x_stats')
	assert.equal(methods.eth_sendRawTransaction, undefined)
	assert.equal(spec.status().pending.length, 0)
})

test('a same-block front-run settles as a mismatch instead of a confirmation', async () => {
	const { market, spec } = await setup()
	await spec.write(market.approve())
	const minOut = ((await spec.read(market.quote(1000n * E18))) * 999n) / 1000n
	const swap = await spec.write(market.swap(1000n * E18, minOut))
	await swap.hash
	// Another trader outbids the user within the block, which no client can foresee.
	await market.queueOther(market.pool, poolAbi, 'swap', [true, 50_000n * E18, 0n])
	await market.mine()
	await spec.sync()
	const settled = await swap.settled
	assert.equal(settled.predicted.status, 'success')
	assert.equal(settled.status, 'reverted')
	assert.equal(settled.matched, false)
	assert.equal(await spec.read(market.balance(market.b)), 0n, 'the view healed to the mined outcome')
})

test('a pending transaction broken by a new block raises onRisk while still unmined', async () => {
	// Hold the swap in the wallet so it stays unmined across the block.
	let release = () => {}
	let hold = false
	const { market, spec } = await setup({}, (wallet) => {
		const send = wallet.sendTransaction
		wallet.sendTransaction = async (transaction) => {
			if (hold) await new Promise((resolve) => (release = resolve))
			return send(transaction)
		}
	})
	await (await spec.write(market.approve())).hash
	await market.mine()
	await spec.sync()
	hold = true
	const risks = []
	const minOut = ((await spec.read(market.quote(1000n * E18))) * 999n) / 1000n
	const swap = await spec.write(market.swap(1000n * E18, minOut), { onRisk: (prediction) => risks.push(prediction) })
	await market.queueOther(market.pool, poolAbi, 'swap', [true, 50_000n * E18, 0n])
	await market.mine()
	await spec.sync()
	assert.equal(risks.length, 1)
	assert.equal(risks[0].status, 'reverted')
	assert.equal(risks[0].revertData.length, 2 + 8 + 128)
	release()
	await swap.hash
})

test('a reorg restores the unmined view and re-applies the lost transaction', async () => {
	const { market, spec } = await setup()
	const balance = market.balance(market.a)
	const start = await truth(market, balance)
	const snapshot = await market.oracle('evm_snapshot')
	let reorgs = 0
	const send = { address: market.a, abi: tokenAbi, functionName: 'transfer', args: [other, 7n] }
	const transfer = await spec.write(send, { onReorg: () => reorgs++ })
	await transfer.hash
	await market.mine()
	await spec.sync()
	assert.equal((await transfer.settled).matched, true)
	assert.equal(spec.status().pending.length, 0)
	const before = spec.status()
	await market.oracle('evm_revert', [snapshot])
	await market.queueOther(market.b, tokenAbi, 'mint', [account.address, 3n])
	await market.mine()
	await spec.sync()
	const now = spec.status()
	assert.equal(now.blockNumber, before.blockNumber)
	assert.notEqual(now.blockHash, before.blockHash)
	assert.equal(reorgs, 1)
	assert.equal(now.pending.length, 1)
	assert.equal(await truth(market, balance), start)
	assert.equal(await spec.read(balance), start - 7n)
	assert.equal(await spec.read(market.balance(market.b)), 3n)
})

test('watches equal upstream after every random block and skip unaffected reads', async () => {
	const { market, spec } = await setup({ extraTokens: 12 })
	const seen = new Map()
	for (const token of market.tokens) await spec.watch(market.balance(token), ({ value }) => seen.set(token, value))
	const base = spec.status()
	let random = 4126
	const next = (n) => (random = (random * 48271) % 2147483647) % n
	let touched = 0
	for (let block = 0; block < 25; block++) {
		const writes = new Set(Array.from({ length: next(3) }, () => market.tokens[next(12)]))
		touched += writes.size
		for (const token of writes)
			await market.queueOther(token, tokenAbi, 'mint', [account.address, BigInt(1 + next(1e9))])
		await market.mine()
		await spec.sync()
		for (const token of market.tokens) assert.equal(seen.get(token), await truth(market, market.balance(token)))
	}
	const { evaluations } = spec.status()
	assert.equal(evaluations - base.evaluations, touched, 'exactly the affected reads ran')
})

test('a watch reports speculative then confirmed', async () => {
	const { market, spec } = await setup()
	const updates = []
	await spec.watch(market.balance(market.a, other), ({ value, speculative }) => updates.push([value, speculative]))
	await spec.watch(market.balance(market.b), () => updates.push('unrelated'))
	updates.length = 0
	const { hash } = await spec.write({ address: market.a, abi: tokenAbi, functionName: 'transfer', args: [other, 7n] })
	await hash
	await market.mine()
	await spec.sync()
	assert.deepEqual(updates, [
		[7n, true],
		[7n, false],
	])
})

test('a transaction mined before the wallet returns its hash still settles as confirmed', async () => {
	const { market, spec } = await setup({}, (wallet) => {
		const send = wallet.sendTransaction
		wallet.sendTransaction = async (transaction) => {
			const hash = await send(transaction)
			await market.mine()
			await new Promise((resolve) => setTimeout(resolve, 200))
			return hash
		}
	})
	const sent = await spec.write({ address: market.a, abi: tokenAbi, functionName: 'transfer', args: [other, 7n] })
	while (Number(await market.oracle('eth_getTransactionCount', [account.address, 'latest'])) === 0);
	await spec.sync()
	const { status, matched } = await sent.settled
	assert.deepEqual([status, matched], ['success', true])
	assert.equal(await spec.read(market.balance(market.a, other)), 7n)
})

test('wallet rejection rolls the prediction back', async () => {
	const { market, spec } = await setup({}, (wallet) => {
		wallet.sendTransaction = async () => {
			throw new Error('User rejected the request')
		}
	})
	const before = await spec.read(market.balance(market.a))
	const sent = await spec.write({ address: market.a, abi: tokenAbi, functionName: 'transfer', args: [other, 7n] })
	await assert.rejects(sent.hash, /User rejected/)
	assert.equal((await sent.settled).status, 'rejected')
	assert.equal(await spec.read(market.balance(market.a)), before)
})

test('reads survive an upstream outage and report their age', async () => {
	const { market, spec } = await setup()
	const value = await spec.read(market.quote(E18))
	await market.oracle('x_down', [true])
	await assert.rejects(spec.sync())
	assert.equal(await spec.read(market.quote(E18)), value)
	assert(spec.status().error)
	await market.oracle('x_down', [false])
	await spec.sync()
	assert.equal(spec.status().error, undefined)
})

test('reads stay exact without code overrides upstream, across gaps and native balance changes', async () => {
	for (const disabled of [[], ['eth_call']]) {
		const { market, spec } = await setup()
		const probe = '0x00000000000000000000000000000000000bee01'
		const clock = '0x00000000000000000000000000000000000bee02'
		// return(balance(other)) and return(timestamp)
		await market.oracle('anvil_setCode', [probe, `0x73${other.slice(2)}315f5260205ff3`])
		await market.oracle('anvil_setCode', [clock, '0x425f5260205ff3'])
		await market.mine()
		await market.oracle('x_disable', [disabled])
		await spec.sync()
		const seen = {}
		await spec.watch({ to: probe, data: '0x' }, ({ value }) => (seen.balance = BigInt(value)))
		await spec.watch({ to: clock, data: '0x' }, ({ value }) => (seen.time = BigInt(value)))
		await spec.watch(market.balance(market.a), ({ value }) => (seen.token = value))
		for (let round = 1n; round <= 3n; round++) {
			await market.oracle('eth_sendTransaction', [
				{ from: market.dev, to: other, value: '0x5', gasPrice: '0x12a05f200' },
			])
			await market.queueOther(market.a, tokenAbi, 'mint', [account.address, 1n])
			await market.mine()
			if (round === 2n) await market.mine() // a block this client never sees
			await spec.sync()
			const header = await market.oracle('eth_getBlockByNumber', ['latest', false])
			assert.deepEqual(seen, { balance: 5n * round, time: BigInt(header.timestamp), token: 100_000n * E18 + round })
		}
		const { methods } = await market.oracle('x_stats')
		if (disabled.length) assert(methods.eth_getStorageAt > 3, 'control: the slow path ran')
	}
})

test('a cold dependent write costs a bounded number of round trips', async () => {
	const { market, spec } = await setup()
	await spec.write(market.approve())
	await market.oracle('x_latency', [100])
	const start = performance.now()
	const swap = await spec.write(market.swap(E18))
	assert.equal(swap.prediction.status, 'success')
	// Nine keys are unknown. Fetching them one at a time would take over 900 ms.
	assert(performance.now() - start < 800)
	await market.oracle('x_latency', [0])
	await swap.hash
})

test('concurrent writes get distinct nonces while blocks arrive', async () => {
	const { market, spec } = await setup()
	const transfer = { address: market.a, abi: tokenAbi, functionName: 'transfer', args: [other, 1n] }
	const writes = []
	for (let round = 0; round < 4; round++) {
		writes.push(spec.write(transfer), spec.write(transfer))
		if (round % 2) await market.mine()
		await spec.sync()
	}
	const sent = await Promise.all(writes)
	const hashes = await Promise.all(sent.map(({ hash }) => hash))
	assert.equal(new Set(hashes).size, 8)
	await market.mine()
	await spec.sync()
	assert.equal(await truth(market, market.balance(market.a, other)), 8n)
	assert.equal(await spec.read(market.balance(market.a, other)), 8n)
	assert.equal(spec.status().pending.length, 0)
})

test('a bulk read that straddles a block is detected', async () => {
	const { market } = await setup()
	const slot = `0x${'0'.repeat(64)}`
	const read = () => readLatestState(market.oracle, new Map([[market.pool, [slot]]]), [account.address.toLowerCase()])
	const header = () => market.oracle('eth_getBlockByNumber', ['latest', false])
	const before = await header()
	const same = await read()
	assert(same.matches(before))
	assert.equal(
		same.storage.get(market.pool).get(slot),
		await market.oracle('eth_getStorageAt', [market.pool, slot, 'latest']),
	)
	await market.mine()
	const later = await read()
	assert.equal(later.matches(before), false)
	assert(later.matches(await header()))
})

test('code classification skips PUSH data and Solidity metadata', () => {
	assert.equal(classifyCode('0x42').observesBlock, true)
	assert.equal(classifyCode('0x604200').observesBlock, false)
	assert.equal(classifyCode(`0x7f${'42'.repeat(32)}00`).observesBlock, false)
	assert.equal(classifyCode('0x604243').observesBlock, true)
	assert.equal(classifyCode('0x5f5f5ff0').fixed, false)
	assert.equal(classifyCode('0xef0100').fixed, false)
	for (const { evm } of Object.values(contractAbi))
		assert.deepEqual(classifyCode(`0x${evm.deployedBytecode.object}`), { observesBlock: false, fixed: true })
})
