import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { createHttpClient } from '@tevm/http-client'
import { createMemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { startServer } from './bench/startServer.mjs'
import { batched, Coin, deployPools, flights, today, Vault } from './bench/workloads.mjs'
import { encodeWithRefs } from './src/encodeWithRefs.js'
import { createFlightClient, createFlightEngine, FlightError, Ref } from './src/index.js'
import { resolveExpression } from './src/resolveExpression.js'

const A = `0x${'a1'.repeat(20)}`
const B = `0x${'b2'.repeat(20)}`
let plain
let extended
let users
before(async () => {
	plain = await startServer('plain')
	extended = await startServer('flight')
	users = (await createHttpClient({ url: plain.direct }).request({ method: 'eth_accounts' })).slice(0, 4)
})
after(() => {
	plain.stop()
	extended.stop()
})

/** Start an isolated in-process flight server and record the requests its engine executes. */
const isolated = async (options, run) => {
	const local = createMemoryClient()
	const engine = local.transport.tevm
	const server = createServer({ transport: { tevm: createFlightEngine(engine, options) } }).listen(0, '127.0.0.1')
	await once(server, 'listening')
	const client = createHttpClient({ url: `http://127.0.0.1:${server.address().port}` })
	try {
		await run({ client, engine, ...createFlightClient(client) })
	} finally {
		await new Promise((resolve) => {
			server.close(resolve)
			server.closeAllConnections()
		})
		await local.tevmClose()
	}
}
/** Send requests through a wrapped engine without HTTP. */
const wrapRpc = (engine) => ({
	request: async (request) => {
		const { result, error } = JSON.parse(await engine.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, ...request })))
		if (error) throw Object.assign(new Error(error.message), error)
		return result
	},
})
const setBalance = (address, value) => ['anvil_setBalance', [address, value]]

test('all arms compute the same setup and route', async () => {
	const results = []
	for (const [server, create] of [
		[plain, today],
		[plain, batched],
		[extended, flights],
	]) {
		const pools = await deployPools(server.direct, users[0], 5)
		const arm = create(server.url)
		results.push([await arm.setup(users), await arm.route(users[0], pools)])
	}
	assert.deepEqual(results[0][0], { deposits: 4n, held: 4000n })
	assert.deepEqual(results[1], results[0])
	assert.deepEqual(results[2], results[0])
})

test('a flight uses one request after the handshake', async () => {
	const arm = flights(extended.url)
	await arm.flight(() => null)
	await extended.network()
	await arm.setup(users)
	assert.equal((await extended.network()).posts, 1)
})

test('a failed step restores all earlier writes, blocks and nonces', () =>
	isolated({}, async ({ client, flight }) => {
		const [from] = await client.request({ method: 'eth_accounts' })
		const failure = await flight((f) => {
			f.request(...setBalance(A, 7n))
			const coin = f.deploy({ from, ...Coin })
			const vault = f.deploy({ from, ...Vault, args: [coin] })
			f.write({ from, address: vault, abi: Vault.abi, functionName: 'deposit', args: [1n] })
		}).catch((error) => error)
		assert.ok(failure instanceof FlightError)
		assert.equal(failure.rolledBack, true)
		// Steps: setBalance, then send + receipt + check for each deployment, then the deposit.
		assert.equal(failure.step, 7)
		assert.equal(await client.getBalance({ address: A }), 0n)
		assert.equal(await client.getBlockNumber({ cacheTime: 0 }), 0n)
		assert.equal(await client.getTransactionCount({ address: from }), 0)
	}))

test('negative control: a client-side snapshot erases another client, a flight does not', () =>
	isolated({}, async ({ client, engine }) => {
		const id = await client.request({ method: 'evm_snapshot' })
		await client.tevm.setAccount({ address: B, balance: 5n })
		await client.request({ method: 'evm_revert', params: [id] })
		assert.equal(await client.getBalance({ address: B }), 0n)

		// Submit both in one tick, straight to the wrapper, so the write must arrive during the flight.
		const wrapped = createFlightEngine(engine)
		const direct = createFlightClient(wrapRpc(wrapped))
		await direct.flight(() => null)
		const failing = direct
			.flight((f) => {
				for (let index = 0; index < 50; index++) f.request(...setBalance(A, BigInt(index)))
				f.check('0x0', '0x1', 'stop')
			})
			.catch((error) => error)
		const writes = Array.from({ length: 20 }, async (_, index) => {
			for (let turn = 0; turn < index; turn++) await null
			await wrapped.request({ method: 'anvil_setBalance', params: [B, `0x${(index + 1).toString(16)}`] })
		})
		assert.equal((await failing).rolledBack, true)
		await Promise.all(writes)
		assert.equal(await client.getBalance({ address: B }), 20n)
		assert.equal(await client.getBalance({ address: A }), 0n)
	}))

test('lost requests and lost responses never repeat or drop a flight', async () => {
	const direct = createHttpClient({ url: extended.direct })
	const coin = (await direct.tevm.deploy({ from: users[0], ...Coin })).createdAddress
	const { flight } = flights(extended.url)
	await extended.network({ loseRequestEvery: 3, loseResponseEvery: 4 })
	for (let index = 0; index < 30; index++)
		await flight((f) =>
			f.write({ from: users[0], address: coin, abi: Coin.abi, functionName: 'mint', args: [A, 1n] }).get('status'),
		)
	await extended.network({ loseRequestEvery: 0, loseResponseEvery: 0 })
	assert.equal((await direct.tevm.contract({ to: coin, abi: Coin.abi, functionName: 'totalSupply' })).data, 30n)
})

test('replays join, and changed, expired or foreign flights are refused without running', () =>
	isolated({ maxEntries: 2 }, async ({ client, flight }) => {
		const { epoch, issued } = await client.request({ method: 'tevm_openFlights' })
		const mine = { method: 'anvil_mine', params: ['0x1'] }
		const make = (name, extra) => ({ id: name.padEnd(16, '-'), epoch, since: issued, steps: [mine], out: [], ...extra })
		const run = async (value) => (await client.request({ method: 'tevm_runFlight', params: [value] })).outcome
		const height = () => client.getBlockNumber({ cacheTime: 0 })
		const both = await Promise.all([run(make('a')), run(make('a'))])
		assert.deepEqual(both, [
			{ ok: true, value: [] },
			{ ok: true, value: [] },
		])
		assert.equal(await height(), 1n)
		assert.equal((await run(make('a', { steps: [mine, mine] }))).lost, 'conflict')
		assert.equal((await run(make('b', { epoch: 'other' }))).lost, 'restarted')
		await run(make('c'))
		await run(make('d'))
		assert.equal((await run(make('a'))).lost, 'expired')
		assert.equal(await height(), 3n)
		// A new client learns the current horizon and proceeds.
		assert.equal(await flight((f) => f.request('eth_blockNumber')), '0x3')
	}))

test('a client with an old horizon recovers when its first delivery is refused', () =>
	isolated({ maxEntries: 1 }, async ({ client, flight }) => {
		await flight(() => null)
		const other = createFlightClient(client)
		for (let index = 0; index < 5; index++) await other.flight((f) => f.request('anvil_mine', ['0x1']))
		await flight((f) => f.request('anvil_mine', ['0x1']))
		assert.equal(await client.getBlockNumber({ cacheTime: 0 }), 6n)
	}))

test('refs work in ABI arguments, words and addresses', () =>
	isolated({}, async ({ client, flight }) => {
		const [from] = await client.request({ method: 'eth_accounts' })
		const result = await flight((f) => {
			const coin = f.deploy({ from, ...Coin })
			const vault = f.deploy({ from, ...Vault, args: [coin] })
			const linked = f.read({ address: vault, abi: Vault.abi, functionName: 'coin' })
			f.write({ from, address: linked.address(), abi: Coin.abi, functionName: 'mint', args: [vault, 9n] })
			const supply = f.read({ address: coin, abi: Coin.abi, functionName: 'totalSupply' })
			f.check(supply, f.uint(9n))
			return { coin, linked, supply, label: 'kept' }
		})
		assert.equal(result.linked.toLowerCase(), result.coin.toLowerCase())
		assert.equal(result.supply, 9n)
		assert.equal(result.label, 'kept')
	}))

test('invalid programs are rejected before anything runs', () =>
	isolated({ maxSteps: 3 }, async ({ client, flight }) => {
		const rejects = (build, pattern) =>
			assert.rejects(flight(build), (error) => error.rolledBack === true && pattern.test(error.message))
		await rejects((f) => void [1, 2, 3, 4].map(() => f.request('anvil_mine')), /at most 3 steps/)
		await rejects((f) => f.request('evm_revert', ['0x1']), /may not use evm_revert/)
		await rejects((f) => {
			f.request(...setBalance(A, 1n))
			f.request('eth_getBalance', [new Ref(['ref', 9, []]), 'latest'])
		}, /has not run yet/)
		await rejects((f) => f.request('eth_chainId').get('constructor'), /no value at/)
		await assert.rejects(
			flight((f) => f.request('eth_call', [{ $: 1 }])),
			/reserved key/,
		)
		assert.equal(await client.getBalance({ address: A }), 0n)
		assert.throws(() => encodeWithRefs([new Ref(['ref', 0, []])], [{ type: 'uint8' }], () => '0x'), /cannot supply/)
		assert.throws(() => resolveExpression({ $: ['at', '0x00', 0] }, []), /no 32-byte word/)
	}))

test('servers without flights fail clearly, and ordinary JSON-RPC text is unchanged', async () => {
	await assert.rejects(
		flights(plain.url).flight(() => null),
		(error) => error.code === -32601 && error.rolledBack === true,
	)
	const send = async (url, body) => (await fetch(url, { method: 'POST', body })).text()
	for (const body of [
		'{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}',
		'[{"jsonrpc":"2.0","id":1,"method":"eth_chainId"},{"jsonrpc":"2.0","id":2,"method":"missing"}]',
		'{"jsonrpc":"2.0","method":"eth_chainId"}',
		'{"method":"tevm_runFlight"',
	])
		assert.equal(await send(extended.direct, body), await send(plain.direct, body))
})
