import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { encodeAbiParameters, encodeFunctionData, keccak256 } from 'viem'
import { Program, hexToBytes, scout, toSlot } from '../src/scout.mjs'
import { openers, startUpstream, tasks } from '../harness/setup.mjs'

let up
let open
let task
before(async () => {
	up = await startUpstream()
	open = openers(up)
	task = tasks(up)
})
after(() => up.stop())

const run = async (kind, name, extra) => {
	const engine = await open[kind](extra)
	try {
		return { outcome: await task[name](engine), stats: engine.backend?.stats(), profile: engine.backend?.profile() }
	} finally {
		await engine.close()
	}
}
const balanceSlot = (who) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [who, 0n]))
const word = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`
const valueCall = () => ({
	to: up.addresses.portfolio,
	data: encodeFunctionData({ abi: up.abis.Portfolio, functionName: 'value', args: [up.addresses.user] }),
})

test('every task returns the original engine result, natively and in WASM', async () => {
	for (const name of Object.keys(task)) {
		await up.control()
		const { outcome } = await run('original-wasm', name)
		const before = (await up.control()).http
		assert.deepEqual((await run('original-native', name)).outcome, outcome, `${name}: native`)
		for (const kind of ['speculative', 'hybrid']) {
			await up.control()
			const candidate = await run(kind, name)
			const { http } = await up.control()
			assert.deepEqual(candidate.outcome, outcome, `${name}: ${kind}`)
			assert.ok(http <= before, `${name}: ${kind} used ${http} trips, original ${before}`)
			assert.equal(candidate.stats.lastPredictionError, undefined)
		}
	}
})

test('large tasks need an order of magnitude fewer round trips', async () => {
	for (const [name, limit] of [
		['portfolio', 5],
		['swap-simulate', 5],
		['local-agent', 18],
	]) {
		await up.control()
		await run('original-wasm', name)
		const original = (await up.control()).http
		await run('hybrid', name)
		const candidate = (await up.control()).http
		assert.ok(candidate <= limit && candidate * 10 <= original, `${name}: ${original} -> ${candidate}`)
	}
})

test('negative control: a corrupted upstream value does change the compared outcome', async () => {
	const honest = await run('hybrid', 'portfolio')
	const slot = balanceSlot(up.addresses.user)
	const lying = async (url, init) => {
		const response = await fetch(url, init)
		const body = await response.json()
		for (const item of Array.isArray(body) ? body : [body])
			for (const entry of item.result?.storageProof ?? []) if (BigInt(entry.key) === BigInt(slot)) entry.value = '0x1'
		return Response.json(body)
	}
	assert.notDeepEqual((await run('hybrid', 'portfolio', { fetch: lying })).outcome, honest.outcome)
})

test('bad predictions cost reads, never correctness', async () => {
	const expected = (await run('original-wasm', 'swap-send')).outcome
	const junk = Array.from({ length: 40 }, (_, i) => ({
		kind: 'storage',
		address: up.addresses.router,
		slot: word(9_000 + i),
	}))
	const misled = await run('speculative', 'swap-send')
	assert.deepEqual(misled.outcome, expected)
	const blind = await run('hybrid', 'swap-send', { strategy: 'speculate', warm: junk, scoutOptions: { maxSteps: 40 } })
	assert.deepEqual(blind.outcome, expected)
	assert.ok(blind.stats.wastedKeys >= 40)
	assert.ok(blind.stats.unpredicted > 40, 'the engine itself must have loaded what the scout missed')
})

test('a recorded profile loads everything in one state round', async () => {
	const first = await run('hybrid', 'portfolio')
	await up.control()
	const second = await run('hybrid', 'portfolio', { warm: first.profile })
	const { http } = await up.control()
	assert.deepEqual(second.outcome, first.outcome)
	// One round of parallel requests; it may span several HTTP batches of at most 100 calls.
	assert.ok(http <= 3, `${http} trips`)
	assert.equal(second.stats.rounds, 1)
})

test('works when the upstream lacks batching, proofs, or access lists', async () => {
	const expected = (await run('original-wasm', 'swap-simulate')).outcome
	for (const limits of [
		{ batch: false },
		{ proof: false },
		{ accessList: false },
		{ batch: false, proof: false, accessList: false },
	]) {
		await up.control(limits)
		const { outcome } = await run('hybrid', 'swap-simulate')
		assert.deepEqual(outcome, expected, JSON.stringify(limits))
	}
	await up.control()
})

test('transient upstream failures are retried instead of surfacing as contract results', async () => {
	const expected = (await run('original-wasm', 'swap-simulate')).outcome
	await up.control({ failEvery: 5 })
	const candidate = await run('speculative', 'swap-simulate')
	await up.control()
	assert.deepEqual(candidate.outcome, expected)
	assert.ok(candidate.stats.retries > 0)
})

test('state overrides steer the prediction', async () => {
	const slot = balanceSlot(up.addresses.user)
	const overrides = { [up.addresses.tokens[3]]: { stateDiff: { [slot]: word(5_000_000) } } }
	const request = { method: 'eth_call', params: [valueCall(), 'latest', overrides] }
	const results = []
	for (const kind of ['original-wasm', 'speculative', 'hybrid']) {
		const engine = await open[kind]()
		results.push(await engine.request(request))
		await engine.close()
	}
	assert.equal(results[1], results[0])
	assert.equal(results[2], results[0])
	assert.notDeepEqual({ result: results[0] }, (await run('original-wasm', 'portfolio')).outcome)
})

test('resetting the fork drops predictions tied to the old block', async () => {
	const at = up.blockNumber - 60
	const seen = []
	for (const kind of ['original-wasm', 'hybrid']) {
		const engine = await open[kind]()
		const first = await engine.request({ method: 'eth_call', params: [valueCall(), 'latest'] })
		await engine.request({ method: 'anvil_reset', params: [{ forking: { jsonRpcUrl: up.url, blockNumber: at } }] })
		const second = await engine.request({ method: 'eth_call', params: [valueCall(), 'latest'] }).catch((e) => e.message)
		seen.push([first, second])
		await engine.close()
	}
	assert.deepEqual(seen[1], seen[0])
	assert.notEqual(seen[0][0], seen[0][1])
})

test('random local edits, transfers, snapshots, and calls match step by step', async () => {
	const { user, admin, tokens, router } = up.addresses
	let steps = 0
	for (const seed of [1, 2, 3, 4]) {
		let state = seed * 0x9e3779b1
		const random = (n) => {
			state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x1b873593) >>> 0
			return state % n
		}
		const plan = Array.from({ length: 25 }, () => {
			const token = tokens[random(tokens.length)]
			const abi = up.abis.TokenLogic
			switch (random(6)) {
				case 0:
					return ['anvil_setStorageAt', [token, balanceSlot(user), word(random(1e9))]]
				case 1:
					return [
						'eth_sendTransaction',
						[
							{
								from: user,
								to: token,
								gas: '0x30d40',
								data: encodeFunctionData({ abi, functionName: 'move', args: [user, admin, BigInt(random(2000))] }),
							},
						],
					]
				case 2:
					return ['evm_snapshot', []]
				case 3:
					return ['evm_revert', ['0x1']]
				case 4:
					return [
						'eth_call',
						[
							{
								from: user,
								to: router,
								data: encodeFunctionData({
									abi: up.abis.Router,
									functionName: 'swap',
									args: [BigInt(1 + random(5e8)), 0n],
								}),
							},
							'latest',
						],
					]
				default:
					return ['eth_call', [valueCall(), 'latest']]
			}
		})
		const logs = []
		for (const kind of ['original-wasm', 'speculative', 'hybrid']) {
			const engine = await open[kind]()
			const log = []
			for (const [method, params] of plan)
				log.push(await engine.request({ method, params }).catch((e) => ({ code: e.code, data: e.data })))
			logs.push(log)
			await engine.close()
		}
		steps += plan.length
		assert.deepEqual(logs[1], logs[0], `seed ${seed}: speculative`)
		assert.deepEqual(logs[2], logs[0], `seed ${seed}: hybrid`)
	}
	assert.equal(steps, 100)
})

test('scout finds parallel keys behind an unknown in one pass and stops at dependent ones', async () => {
	// s = SLOAD(0); if (s == 0) revert; SLOAD(1) + SLOAD(2); SLOAD(s)
	const code = '0x5f548015601157600154600254015054005b5f5ffd'
	const program = new Program(hexToBytes(code))
	const plan = await scout({
		from: 1n,
		to: 2n,
		value: 0n,
		data: new Uint8Array(),
		block: {},
		read: (kind) => (kind === 'code' ? program : undefined),
	})
	assert.deepEqual(
		[...plan.misses.values()].map((m) => m.slot),
		[toSlot(0n), toSlot(1n), toSlot(2n)],
	)
})
