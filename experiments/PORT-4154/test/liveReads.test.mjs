import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { decodeFunctionResult, encodeFunctionData, encodeFunctionResult, multicall3Abi, pad, toHex } from 'viem'
import { createWorld, holder, seedHolders } from '../fixtures/createWorld.mjs'
import { decodeAggregate3, encodeAggregate3 } from '../src/createBatchReader.js'
import { createLiveReads } from '../src/createLiveReads.js'
import { readsVolatileState } from '../src/readsVolatileState.js'

const HOLDERS = 12
let world
let snapshot
before(async () => {
	world = await createWorld()
	await seedHolders(world, HOLDERS)
})
after(() => world.node.tevmClose())

/** Every read kind the fixture has, including reverting, nested, clock, balance and code-size reads. */
const allReads = () => {
	const { token, vault, books } = world
	const out = [token.read.totalSupply(), vault.read.rate(), vault.read.totalShares()]
	for (let i = 0; i < HOLDERS + 2; i++) {
		const who = holder(i)
		out.push(
			token.read.balanceOf(who),
			vault.read.assetsOf(who),
			vault.read.pending(who),
			vault.read.requireShares(who),
			vault.read.etherOf(who),
			vault.read.codeSizeOf(who),
		)
	}
	for (let i = 0; i < 6; i++) out.push(books.read.quote((BigInt(i % 3) << 128n) | BigInt(1 + i * 400)))
	return out
}

/** Independent reference: one direct eth_call for each read. */
const direct = async (action) => {
	try {
		const data = await world.rpc('eth_call', [
			{ from: world.multicallAddress, to: action.address, data: encodeFunctionData(action) },
			'latest',
		])
		return { status: 'success', value: decodeFunctionResult({ ...action, data }) }
	} catch {
		return { status: 'failure' }
	}
}
const mismatches = async (live, reads) => {
	const bad = []
	for (let i = 0; i < reads.length; i++) {
		const want = await direct(reads[i])
		const got = live.get(i)
		if (got.status !== want.status || (want.status === 'success' && got.value !== want.value))
			bad.push(`${reads[i].functionName}(${reads[i].args ?? ''}): live ${got.value} direct ${want.value}`)
	}
	return bad
}
const make = (reads, options = {}) =>
	createLiveReads({ client: world.client, reads, multicallAddress: world.multicallAddress, ...options })

test('runs only the reads whose storage changed', async () => {
	const reads = Array.from({ length: HOLDERS }, (_, i) => world.token.read.balanceOf(holder(i)))
	const changes = []
	const live = make(reads, { onChange: (c) => changes.push(c.map((x) => x.index)) })
	await live.warm()
	assert.equal(live.stats().tracked, HOLDERS)
	const executed = live.stats().executed
	await world.write(world.token.write.mint(holder(3), 5n))
	await live.refresh()
	assert.equal(live.stats().executed - executed, 1)
	assert.deepEqual(changes.at(-1), [3])
	await world.rpc('evm_mine')
	assert.deepEqual(await live.refresh(), [])
	assert.equal(live.stats().executed - executed, 1)
	assert.deepEqual(await mismatches(live, reads), [])
})

test('classifies clock and balance reads by the path taken, not by the contract', async () => {
	const { vault } = world
	const live = make([vault.read.assetsOf(holder(1)), vault.read.pending(holder(1)), vault.read.etherOf(holder(1))])
	await live.warm()
	assert.equal(live.stats().tracked, 1)
	assert.equal(live.stats().volatile, 2)
})

test('negative control: ignoring volatile opcodes returns stale results', async () => {
	const reads = [world.vault.read.pending(holder(2)), world.vault.read.etherOf(holder(2))]
	const broken = make(reads, { volatileNames: new Set() })
	const correct = make(reads)
	await broken.warm()
	await correct.warm()
	await world.rpc('evm_increaseTime', [100])
	await world.rpc('anvil_setBalance', [holder(2), '0x77'])
	await world.rpc('evm_mine')
	await broken.refresh()
	await correct.refresh()
	assert.equal((await mismatches(broken, reads)).length, 2)
	assert.deepEqual(await mismatches(correct, reads), [])
})

test('negative control: following Transfer events misses a change that live reads report', async () => {
	const reads = [world.vault.read.pending(holder(4)), world.vault.read.rate()]
	const live = make(reads)
	await live.warm()
	const block = await world.write(world.vault.write.setRate(9n))
	assert.deepEqual(await world.rpc('eth_getLogs', [{ blockHash: block.blockHash }]), [])
	assert.ok((await live.refresh()).some((c) => c.index === 1 && c.state.value === 9n))
})

test('follows a revert to an earlier state, a code change and a direct storage edit', async () => {
	const { token, rpc } = world
	const reads = [token.read.balanceOf(holder(5)), token.read.totalSupply()]
	const live = make(reads)
	await live.warm()
	const original = live.get(0).value
	snapshot = await rpc('evm_snapshot')
	await world.write(token.write.mint(holder(5), 50n))
	await live.refresh()
	assert.equal(live.get(0).value, original + 50n)
	await rpc('evm_revert', [snapshot])
	await live.refresh()
	assert.equal(live.get(0).value, original)

	const code = await rpc('eth_getCode', [token.address, 'latest'])
	await rpc('anvil_setCode', [token.address, '0x602a5f5260205ff3']) // return 42
	await live.refresh()
	assert.deepEqual([live.get(0).value, live.get(1).value], [42n, 42n])
	await rpc('anvil_setCode', [token.address, code])
	await live.refresh()
	assert.equal(live.get(0).value, original)

	await rpc('anvil_setStorageAt', [token.address, pad('0x1', { size: 32 }), pad('0x63', { size: 32 })])
	await live.refresh()
	assert.equal(live.get(1).value, 99n)
})

test('runs again when a block arrives during a refresh', async () => {
	const reads = [world.token.read.balanceOf(holder(6))]
	let armed = false
	const client = {
		request: async (r) => {
			const result = await world.client.request(r)
			if (armed && r.method === 'eth_call') {
				armed = false
				await world.write(world.token.write.mint(holder(6), 1n))
			}
			return result
		},
	}
	const live = createLiveReads({ client, reads, multicallAddress: world.multicallAddress })
	armed = true
	await live.warm()
	assert.equal(live.stats().retries, 1)
	assert.deepEqual(await mismatches(live, reads), [])
})

test('keeps changes for the next refresh when a request fails', async () => {
	const reads = [world.token.read.balanceOf(holder(7))]
	let heads = 0
	let failAt = Number.POSITIVE_INFINITY
	const client = {
		request: (r) => {
			if (r.method === 'eth_getBlockByNumber' && ++heads === failAt) throw new Error('offline')
			return world.client.request(r)
		},
	}
	const live = createLiveReads({ client, reads, multicallAddress: world.multicallAddress })
	await live.warm()
	await world.write(world.token.write.mint(holder(7), 1n))
	failAt = heads + 2 // the check after execution
	await assert.rejects(live.refresh(), /offline/)
	assert.deepEqual(
		(await live.refresh()).map((c) => c.index),
		[0],
	)
	assert.deepEqual(await mismatches(live, reads), [])
})

test('the aggregate3 codec matches viem', () => {
	const calls = ['0x', '0x01', `0x${'ab'.repeat(32)}`, `0x${'cd'.repeat(36)}`].map((data, i) => ({
		to: holder(i),
		data,
	}))
	assert.equal(
		encodeAggregate3(calls),
		encodeFunctionData({
			abi: multicall3Abi,
			functionName: 'aggregate3',
			args: [calls.map((c) => ({ target: c.to, allowFailure: true, callData: c.data }))],
		}),
	)
	const results = calls.map((c, i) => ({ success: i % 2 === 0, returnData: c.data }))
	const raw = encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: results })
	assert.deepEqual(decodeAggregate3(raw, 4), results)
	assert.throws(() => decodeAggregate3(raw, 3))
	assert.throws(() => decodeAggregate3(raw.slice(0, -128), 4))
})

test('the opcode scan skips PUSH data and unreachable bytes only', () => {
	assert.equal(readsVolatileState('0x6042'), false)
	assert.equal(readsVolatileState('0x604242'), true)
	assert.equal(readsVolatileState('0x00fe42'), false, 'unreachable after a terminator')
	assert.equal(readsVolatileState('0x005b42'), true, 'a JUMPDEST makes code reachable again')
	assert.equal(readsVolatileState(`0x7f${'42'.repeat(32)}00`), false)
})

test('random operations never leave a result that differs from a direct call', async () => {
	let state = 0x4154
	const next = (n) => {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0
		return (state >>> 8) % n
	}
	const { token, vault, books, rpc } = world
	const reads = allReads()
	const live = make(reads, { capturesPerRefresh: 24 })
	await live.warm()
	const who = () => holder(next(HOLDERS + 2))
	let saved = await rpc('evm_snapshot')
	const operations = [
		() => world.write(token.write.mint(who(), BigInt(1 + next(50)))),
		() => world.write(token.write.mint(vault.address, BigInt(1 + next(5000)))),
		() => world.write(vault.write.seed(who(), BigInt(1 + next(9)))),
		() => world.write(vault.write.setRate(BigInt(next(4)))),
		() => rpc('evm_increaseTime', [1 + next(1000)]).then(() => rpc('evm_mine')),
		() => rpc('anvil_setBalance', [who(), toHex(next(1000))]),
		() => rpc('anvil_setCode', [who(), next(2) ? '0x' : `0x${'00'.repeat(1 + next(5))}`]),
		() => world.write(books.write.fill(BigInt(next(3)), BigInt(next(40)))),
		() => world.write(books.write.setLevel(BigInt(next(3)), BigInt(next(32)), 7n, BigInt(next(90)))),
		() => rpc('evm_mine'),
		async () => {
			await rpc('evm_revert', [saved])
			saved = await rpc('evm_snapshot')
		},
	]
	const used = new Set()
	for (let round = 0; round < 150; round++) {
		for (let k = next(4); k >= 0; k--) {
			const op = next(operations.length)
			used.add(op)
			await operations[op]()
		}
		await live.refresh()
		assert.deepEqual(await mismatches(live, reads), [], `round ${round}`)
	}
	assert.equal(used.size, operations.length)
	const { executed, refreshes } = live.stats()
	assert.ok(executed < refreshes * reads.length, 'some reads were skipped')
})
