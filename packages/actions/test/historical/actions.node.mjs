import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'

const load = (name) => import(`../../src/${name}.js`)
const { tevmCall } = await load('tevmCall')
const { normalizeStateOverride } = await load('normalizeStateOverride')
const { tevmSetAccount } = await load('tevmSetAccount')
const { withSnapshot } = await load('withSnapshot')
const { withStorageRollback } = await load('withStorageRollback')
const A = `0x${'ab'.repeat(20)}`,
	B = `0x${'cd'.repeat(20)}`
const word = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`
const rpc = (handler) => {
	const requests = []
	return {
		requests,
		async request(request) {
			// Enforce the actual wire boundary, catching leaked bigint and undefined fields.
			const wire = JSON.parse(JSON.stringify(request))
			requests.push(wire)
			return handler(wire, requests.length)
		},
	}
}
let seed = 0x2165
const random = () => {
	seed ^= seed << 13
	seed ^= seed >>> 17
	seed ^= seed << 5
	return seed >>> 0
}

test('call: 512 seeded quantity/data/code override cases preserve caller inputs and exact wire bytes', async () => {
	for (let i = 0; i < 512; i++) {
		const n = BigInt(random()),
			data = `0x${random().toString(16).padStart(8, '0')}`
		const override = { [A]: { balance: '0x0', stateDiff: { '0x1': '0x2' } } }
		const before = structuredClone(override)
		const client = rpc(() => data)
		assert.deepEqual(
			await tevmCall(client, {
				to: A.toUpperCase().replace('0X', '0x'),
				value: n,
				gas: 0n,
				data,
				code: '0x00',
				stateOverride: override,
				blockTag: '0x0',
			}),
			{ rawData: data },
		)
		assert.deepEqual(override, before)
		assert.deepEqual(client.requests, [
			{
				method: 'eth_call',
				params: [
					{ to: A.toUpperCase().replace('0X', '0x'), data, value: `0x${n.toString(16)}`, gas: '0x0' },
					'0x0',
					{ [A]: { ...before[A], code: '0x00' } },
				],
			},
		])
		assert.equal(Object.keys(client.requests[0].params[2]).length, 1)
	}
})

test('call: queue, automined, manually mined, pending and reverted receipt paths have exact effects', async () => {
	for (const mode of ['queue', 'auto', 'manual', 'pending', 'revert']) {
		let receiptReads = 0
		const receipt = { status: mode === 'revert' ? '0x0' : '0x1', gasUsed: '0x5208', logs: [] }
		const client = rpc(({ method }) => {
			if (method === 'eth_accounts') return [A]
			if (method === 'eth_sendTransaction') return word(7)
			if (method === 'eth_getTransactionReceipt') {
				receiptReads++
				return mode === 'pending' || (mode === 'manual' && receiptReads === 1) ? null : receipt
			}
			if (method === 'evm_mine') return null
			throw Error(method)
		})
		const run = () => tevmCall(client, { to: B, value: 0n, addToMempool: true, addToBlockchain: mode !== 'queue' })
		if (mode === 'pending' || mode === 'revert')
			await assert.rejects(run, (error) => {
				assert.equal(error.txHash, word(7))
				assert.match(error.message, mode === 'pending' ? /not mined/ : /reverted/)
				if (mode === 'revert') assert.deepEqual(error.receipt, receipt)
				return true
			})
		else
			assert.deepEqual(
				await run(),
				mode === 'queue' ? { rawData: '0x', txHash: word(7) } : { rawData: '0x', txHash: word(7), receipt },
			)
		const methods = client.requests.map((r) => r.method)
		assert.deepEqual(methods, [
			'eth_accounts',
			'eth_sendTransaction',
			...(mode === 'queue' ? [] : ['eth_getTransactionReceipt']),
			...(['manual', 'pending'].includes(mode) ? ['evm_mine', 'eth_getTransactionReceipt'] : []),
		])
	}
	for (const field of ['code', 'stateOverride', 'blockTag']) {
		const client = rpc(() => {
			throw Error('must not submit')
		})
		await assert.rejects(
			() => tevmCall(client, { addToBlockchain: true, [field]: field === 'stateOverride' ? {} : '0x' }),
			TypeError,
		)
		assert.equal(client.requests.length, 0)
	}
})

test('storage: 1024 seeded short words match independent bigint oracle, normalize idempotently and reject aliases', async () => {
	for (let i = 0; i < 1024; i++) {
		const slot = `0x${random().toString(16)}`,
			value = `0x${random().toString(16).toUpperCase()}`
		const input = { [A]: { stateDiff: { [slot]: value }, balance: '0x0', nonce: '0x0', code: '0x' } }
		const before = structuredClone(input),
			normalized = normalizeStateOverride(input)
		assert.deepEqual(normalized[A].stateDiff, { [word(BigInt(slot))]: word(BigInt(value)) })
		assert.deepEqual(normalizeStateOverride(normalized), normalized)
		assert.deepEqual(input, before)
		const client = rpc(() => null)
		await tevmSetAccount(client, { address: A, storage: { [slot]: value } })
		assert.deepEqual(client.requests, [
			{
				method: 'anvil_setStorageAt',
				params: [A, word(BigInt(slot)), word(BigInt(value)).toUpperCase().replace('0X', '0x')],
			},
		])
	}
	for (const invalid of [
		null,
		[],
		{ [A]: { state: {}, stateDiff: {} } },
		{ [A]: { stateDiff: { '0x1': '0x0', '0x01': '0x1' } } },
		{ [A]: {}, [A.toUpperCase().replace('0X', '0x')]: {} },
		{ [A]: { nonce: '0x00' } },
		{ [A]: { balance: `0x1${'0'.repeat(64)}` } },
		{ [A]: { code: '0x1' } },
		{ [A]: { unknown: '0x0' } },
	])
		assert.throws(() => normalizeStateOverride(invalid), TypeError)
})

test('snapshot: cleanup always runs, preserves thrown identity including undefined, and aggregates both failures', async () => {
	for (const failure of [false, true])
		for (const cleanup of [true, false, null]) {
			const original = Error('original'),
				client = rpc(({ method }) => (method === 'evm_snapshot' ? '0x1' : cleanup))
			const run = () =>
				withSnapshot(client, () => {
					if (failure) throw original
					return 42
				})
			if (cleanup !== true)
				await assert.rejects(run, (e) => {
					assert.match(e.message, /Failed to revert/)
					if (failure) assert.equal(e.errors[0], original)
					return true
				})
			else if (failure) await assert.rejects(run, (e) => e === original)
			else assert.equal(await run(), 42)
			assert.deepEqual(client.requests, [{ method: 'evm_snapshot' }, { method: 'evm_revert', params: ['0x1'] }])
		}
	let caught = false
	try {
		await withSnapshot(
			rpc(({ method }) => (method === 'evm_snapshot' ? 0 : true)),
			() => Promise.reject(undefined),
		)
	} catch (e) {
		caught = true
		assert.equal(e, undefined)
	}
	assert.equal(caught, true)
})

test('storage rollback: partial writes, rejected writes, restoration mismatch and dual errors preserve evidence', async () => {
	for (const kind of ['throw', 'reject', 'restoreReject', 'restoreMismatch', 'success', 'beforeWrite']) {
		let stored = word(3),
			writes = 0
		const original = Error('verification failed')
		const client = rpc(({ method, params }) => {
			if (method === 'eth_getStorageAt') return stored
			writes++
			if (kind === 'restoreReject' && writes === 2) throw Error('restore rejected')
			if (!(kind === 'restoreMismatch' && writes === 2)) stored = params[2]
			return kind === 'reject' && writes === 1 ? false : null
		})
		const run = () =>
			withStorageRollback(client, A, word(1), async (write) => {
				if (kind === 'beforeWrite') throw original
				await write(word(9))
				if (kind !== 'success') throw original
				return 17
			})
		if (kind === 'success') {
			assert.equal(await run(), 17)
			assert.equal(stored, word(9))
			assert.equal(writes, 1)
		} else {
			await assert.rejects(run, (e) => {
				if (kind.startsWith('restore')) {
					assert.ok(e instanceof AggregateError)
					assert.equal(e.errors[0], original)
					assert.equal(e.errors.length, 2)
				} else if (kind === 'reject') assert.match(e.message, /rejected slot/)
				else assert.equal(e, original)
				return true
			})
			if (!kind.startsWith('restore')) assert.equal(stored, word(3))
			assert.equal(writes, kind === 'beforeWrite' ? 0 : 2)
		}
	}
})

const { tevmSimulate } = await load('tevmSimulate')
const { readExecutionRevert, readRpcErrorCode, walkErrorChain } = await load('readExecutionRevert')
const { decodeSimulateRevert } = await load('decodeSimulateRevert')
const { extractAssetChanges } = await load('extractAssetChanges')
const { encodeErrorResult, parseAbi, encodeFunctionResult } = await import('viem')
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const nativeAddress = `0x${'ee'.repeat(20)}`
const topicAddress = (address) => `0x${address.slice(2).padStart(64, '0')}`
const transferLog = (address, amount) => ({
	address,
	topics: [transferTopic, topicAddress(A), topicAddress(B)],
	data: word(amount),
})

test('simulation: 256 seeded mixed outcomes preserve opaque return bytes, gas and raw/native/token logs', async () => {
	const abi = parseAbi(['function result() view returns (uint256)', 'error Denied(uint256 amount)'])
	for (let i = 0; i < 256; i++) {
		const amount = BigInt(random()),
			native = transferLog(nativeAddress, amount),
			token = transferLog(A, amount + 1n)
		const revertData = encodeErrorResult({ abi, errorName: 'Denied', args: [amount] })
		const client = rpc(({ method, params }) => {
			assert.equal(method, 'eth_simulateV1')
			assert.equal(params[1], '0x1')
			assert.equal(params[0].validation, false)
			assert.equal(params[0].traceTransfers, true)
			assert.equal(params[0].blockStateCalls[0].calls.length, 3)
			return [
				{
					calls: [
						{ status: '0x1', returnData: '0x1234', gasUsed: '0x0', logs: [native, token] },
						{
							status: '0x0',
							returnData: revertData,
							gasUsed: '0x10',
							error: { code: 3, message: 'execution reverted', data: '0x' },
							logs: [],
						},
						{
							status: '0x1',
							returnData: encodeFunctionResult({ abi, functionName: 'result', result: amount }),
							gasUsed: '0x1',
							logs: [],
						},
					],
				},
			]
		})
		const result = await tevmSimulate(client, {
			calls: Array.from({ length: 3 }, () => ({ from: A, to: B, abi, functionName: 'result' })),
			trace: false,
			blockTag: '0x0001',
		})
		assert.equal(result.success, false)
		assert.equal(result.totalGasUsed, 17n)
		assert.equal(result.calls[0].returnData, '0x1234')
		assert.equal('result' in result.calls[0], false)
		assert.deepEqual(result.calls[0].rawLogs, [native, token])
		assert.deepEqual(result.calls[0].logs, [token])
		assert.deepEqual(
			result.assetChanges.map((c) => [c.type, c.amount]),
			[
				['native', amount],
				['erc20', amount + 1n],
			],
		)
		assert.equal(result.calls[1].returnData, revertData)
		assert.equal(result.calls[1].error.data, revertData)
		assert.equal(result.calls[1].error.errorName, 'Denied')
		assert.deepEqual(result.calls[1].error.args, [amount])
		assert.equal(result.calls[2].result, amount)
		assert.equal(result.stateDiff, null)
		assert.equal(result.callTrace, null)
		assert.equal(client.requests.length, 1)
	}
})

test('simulation: malformed bundle cardinality fails closed and infrastructure errors never trigger fallback', async () => {
	for (const response of [null, {}, [], [{ calls: [] }], [{ calls: [{}, {}] }], [{ calls: [{}] }, { calls: [{}] }]]) {
		const client = rpc(() => response)
		await assert.rejects(
			() => tevmSimulate(client, { calls: [{ from: A, to: B }], trace: false }),
			/Expected one eth_simulateV1/,
		)
		assert.equal(client.requests.length, 1)
	}
	for (const code of [-32602, -32000, -32005, 429]) {
		const original = Object.assign(Error('provider unavailable'), { code }),
			client = rpc(() => {
				throw original
			})
		await assert.rejects(
			() => tevmSimulate(client, { calls: [{ from: A, to: B }] }),
			(e) => e === original,
		)
		// Backends without the tracing extension reject its field as invalid params, so only that code earns one plain retry.
		assert.equal(client.requests.length, code === -32602 ? 2 : 1)
		const [first, retry] = client.requests
		assert.equal(first.method, 'eth_simulateV1')
		assert.equal(first.params[0].zevmTrace, true)
		if (code === -32602) {
			const expected = structuredClone(first)
			delete expected.params[0].zevmTrace
			assert.deepEqual(retry, expected, 'retry must preserve the entire untraced request')
		}
	}
	const unsupported = rpc(() => {
		throw Object.assign(Error('wrapped'), { code: -1, cause: { code: -32601 } })
	})
	await assert.rejects(
		() => tevmSimulate(unsupported, { calls: [{ from: A }], blockTag: '0x1' }),
		/requires eth_simulateV1/,
	)
	assert.equal(unsupported.requests.length, 1)
})

test('asset extraction: native pseudo-address is path sensitive; failed calls and malformed topics never invent transfers', () => {
	const native = transferLog(nativeAddress, 8n),
		token = transferLog(A, 9n)
	const outcome = {
		success: true,
		returnData: '0x',
		gasUsed: 0n,
		logs: [native, token],
		stateDiff: null,
		callTrace: null,
	}
	const call = { from: A, to: B, value: 7n }
	const v1 = extractAssetChanges(call, outcome, true),
		snapshot = extractAssetChanges(call, outcome, false)
	assert.deepEqual(
		v1.changes.map((x) => [x.type, x.amount]),
		[
			['native', 8n],
			['erc20', 9n],
		],
	)
	assert.deepEqual(
		snapshot.changes.map((x) => [x.type, x.amount]),
		[
			['native', 7n],
			['erc20', 8n],
			['erc20', 9n],
		],
	)
	assert.deepEqual(snapshot.logs, outcome.logs)
	assert.deepEqual(extractAssetChanges(call, { ...outcome, success: false }, true), { changes: [], logs: outcome.logs })
	for (const topics of [
		[],
		[transferTopic],
		[transferTopic, '0x', topicAddress(B)],
		[word(1), topicAddress(A), topicAddress(B)],
	]) {
		const malformed = { ...token, topics }
		assert.deepEqual(extractAssetChanges({ from: A }, { ...outcome, logs: [malformed] }, true), {
			changes: [],
			logs: [malformed],
		})
	}
})

test('reverts: wrapped/cyclic errors terminate, preserve bytes and distinguish infrastructure failures from execution', () => {
	const abi = parseAbi(['error Denied(uint256 amount)'])
	for (let depth = 0; depth < 12; depth++) {
		const data = encodeErrorResult({ abi, errorName: 'Denied', args: [BigInt(depth)] })
		let error = { code: -32000, message: 'execution reverted: denied', data }
		for (let i = 0; i < depth; i++) error = { code: -1, message: 'wrapper', data: '0x', cause: error }
		const parsed = readExecutionRevert(error)
		if (depth < 12) {
			assert.equal(parsed.data, data)
			assert.equal(parsed.isHalt, false)
			assert.equal(readRpcErrorCode(error), -32000)
		}
		assert.deepEqual(decodeSimulateRevert('denied', data, abi).args, [BigInt(depth)])
	}
	const cycle = { code: -1, message: 'cycle' }
	cycle.cause = cycle
	assert.equal(walkErrorChain(cycle).length, 1)
	assert.equal(readExecutionRevert(cycle), undefined)
	for (const message of ['rate limit', 'execution revertedness', 'network failed', 'invalid argument'])
		assert.equal(readExecutionRevert({ code: -32000, message }), undefined)
	assert.equal(readExecutionRevert({ code: -32000, message: 'out of gas' }), undefined)
	assert.deepEqual(readExecutionRevert({ code: -32000, message: 'out of gas' }, { includeHalts: true }), {
		message: 'out of gas',
		data: '0x',
		isHalt: true,
	})
	for (let i = 0; i < 128; i++) {
		const data = `0xdeadbeef${random().toString(16).padStart(8, '0')}`
		assert.deepEqual(decodeSimulateRevert('opaque', data), { message: 'opaque', data })
	}
})

test('protocol integration: production actions cross a real loopback HTTP JSON-RPC boundary', async () => {
	const { createServer } = await import('node:http')
	const seen = []
	const server = createServer(async (request, response) => {
		let body = ''
		for await (const chunk of request) body += chunk
		const payload = JSON.parse(body)
		seen.push(payload)
		response.setHeader('content-type', 'application/json')
		response.end(
			JSON.stringify({
				jsonrpc: '2.0',
				id: payload.id,
				...(payload.method === 'eth_call'
					? { result: '0x0001' }
					: { result: [{ calls: [{ status: '0x1', returnData: '0xff', gasUsed: '0x7', logs: [] }] }] }),
			}),
		)
	})
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
	try {
		const address = server.address()
		let id = 0
		const client = {
			async request(request) {
				const response = await fetch(`http://127.0.0.1:${address.port}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ jsonrpc: '2.0', id: ++id, ...request }),
				})
				const payload = await response.json()
				if (payload.error) throw Object.assign(Error(payload.error.message), payload.error)
				return payload.result
			},
		}
		assert.deepEqual(await tevmCall(client, { from: A, to: B, data: '0x0000', value: 0n }), { rawData: '0x0001' })
		const result = await tevmSimulate(client, { calls: [{ from: A, to: B }], trace: false })
		assert.equal(result.calls[0].returnData, '0xff')
		assert.equal(result.totalGasUsed, 7n)
		assert.deepEqual(
			seen.map((p) => p.method),
			['eth_call', 'eth_simulateV1'],
		)
		assert.deepEqual(seen[0].params, [{ to: B, from: A, data: '0x0000', value: '0x0' }, 'latest'])
	} finally {
		await new Promise((resolve) => server.close(resolve))
	}
})

const { tevmDeal } = await load('tevmDeal')
const { erc20BalanceSlotCandidates, iterateErc20BalanceSlotCandidates } = await load('erc20BalanceSlotCandidates')
const { tevmGetAccount } = await load('tevmGetAccount')
const { tevmDumpState } = await load('tevmDumpState')
const { tevmLoadState } = await load('tevmLoadState')

// A deliberately small storage/RPC reference model, not an EVM and not E2E.
function tokenModel({ packed = false, unsupported = false, corrupt = false } = {}) {
	const key = word(7),
		sibling = word(8),
		initial = word(19)
	const storage = new Map([
		[key, initial],
		[sibling, word(999)],
	])
	let snapshot,
		probes = 0
	const client = rpc(({ method, params }) => {
		if (method === 'eth_createAccessList')
			return {
				accessList: [
					{ address: B, storageKeys: [key] },
					{ address: A, storageKeys: [sibling] },
				],
			}
		if (method === 'eth_call') {
			assert.equal(params[0].to, B)
			assert.equal(params[0].data, `0x70a08231${A.slice(2).padStart(64, '0')}`)
			if (params[2] && unsupported) throw Object.assign(Error('state overrides unsupported'), { code: -32602 })
			const value = params[2]?.[B]?.stateDiff?.[key] ?? storage.get(key)
			if (params[2]) probes++
			return word(packed ? BigInt(value) & ((1n << 128n) - 1n) : BigInt(value))
		}
		if (method === 'eth_getStorageAt') return storage.get(params[1]) ?? word(0)
		if (method === 'anvil_setStorageAt') {
			storage.set(params[1], corrupt && BigInt(params[2]) === 42n ? word(43) : params[2])
			return null
		}
		if (method === 'evm_snapshot') {
			snapshot = new Map(storage)
			return '0x1'
		}
		if (method === 'evm_revert') {
			storage.clear()
			for (const pair of snapshot) storage.set(...pair)
			return true
		}
		throw Error(`Unexpected ${method}`)
	})
	return { client, storage, key, sibling, initial, probes: () => probes }
}

test('deal: access-list proxy slot proof is read-only, writes only token storage, and verifies final balance', async () => {
	const model = tokenModel()
	const result = await tevmDeal(model.client, { address: A, erc20: B, amount: 42n })
	assert.deepEqual(result, { address: A, erc20: B, amount: 42n, slot: model.key })
	assert.equal(model.probes(), 2)
	assert.equal(model.storage.get(model.key), word(42))
	assert.equal(model.storage.get(model.sibling), word(999))
	const writes = model.client.requests.filter((r) => r.method === 'anvil_setStorageAt')
	assert.deepEqual(writes, [{ method: 'anvil_setStorageAt', params: [B, model.key, word(42)] }])
	assert.equal(
		model.client.requests.some((r) => r.method === 'evm_snapshot'),
		false,
	)
	assert.equal(model.client.requests.length, 7)
})

test('deal: packed balance negative control fails proof without writes; failed verification restores exact saved data', async () => {
	const packed = tokenModel({ packed: true })
	await assert.rejects(
		() => tevmDeal(packed.client, { address: A, erc20: B, amount: 42n, slot: packed.key }),
		/full balance/,
	)
	assert.equal(packed.storage.get(packed.key), packed.initial)
	assert.equal(
		packed.client.requests.some((r) => r.method === 'anvil_setStorageAt'),
		false,
	)
	const corrupt = tokenModel({ corrupt: true })
	await assert.rejects(
		() => tevmDeal(corrupt.client, { address: A, erc20: B, amount: 42n, slot: corrupt.key }),
		/is 43 after writing 42/,
	)
	assert.equal(corrupt.storage.get(corrupt.key), corrupt.initial)
	assert.deepEqual(
		corrupt.client.requests.filter((r) => r.method === 'anvil_setStorageAt').map((r) => r.params),
		[
			[B, corrupt.key, word(42)],
			[B, corrupt.key, corrupt.initial],
		],
	)
})

test('deal: unsupported call overrides use reverted snapshot probes, preserve sibling data and finish with one lasting write', async () => {
	const model = tokenModel({ unsupported: true })
	await tevmDeal(model.client, { address: A, erc20: B, amount: 42n, slot: model.key })
	assert.equal(model.storage.get(model.key), word(42))
	assert.equal(model.storage.get(model.sibling), word(999))
	const methods = model.client.requests.map((r) => r.method)
	assert.equal(methods.filter((m) => m === 'evm_snapshot').length, 1)
	assert.equal(methods.filter((m) => m === 'evm_revert').length, 1)
	const writes = model.client.requests.filter((r) => r.method === 'anvil_setStorageAt')
	assert.deepEqual(
		writes.map((r) => r.params[2]),
		[`0x${'aa'.repeat(32)}`, `0x${'55'.repeat(32)}`, word(42)],
	)
	assert.ok(methods.indexOf('evm_revert') < methods.lastIndexOf('anvil_setStorageAt'))
})

test('deal candidate performance: access-list hit stays lazy, dedupes casing/padding and bounds exhaustive candidates', () => {
	const first = word(0xab)
	const keys = [first, word(2)]
	let reads = 0
	Object.defineProperty(keys, 1, {
		get() {
			reads++
			return word(2)
		},
	})
	const iterator = iterateErc20BalanceSlotCandidates(A, keys)
	assert.deepEqual(iterator.next(), { done: false, value: first })
	assert.equal(reads, 0, 'an early match must leave the rest of the access list untouched')
	assert.deepEqual(iterator.next(), { done: false, value: word(2) })
	assert.equal(reads, 1)
	const all = erc20BalanceSlotCandidates(A, [first, '0xab', first.toUpperCase().replace('0X', '0x')])
	assert.deepEqual(all, erc20BalanceSlotCandidates(A, [first]), 'equivalent keys must yield identical candidates')
	assert.equal(new Set(all).size, all.length)
	assert.ok(all.length <= 45)
	assert.equal(all[0], first)
	const start = performance.now()
	for (let i = 0; i < 5000; i++) assert.equal(iterateErc20BalanceSlotCandidates(A, [first]).next().value, first)
	// Broad catastrophic-regression guard; access-list reads above are the deterministic performance contract.
	assert.ok(performance.now() - start < 5000)
})

test('account and state wrappers preserve opaque bytes, arbitrary precision values and original backend errors', async () => {
	for (let i = 0; i < 128; i++) {
		const balance = (BigInt(random()) << 192n) + BigInt(random()),
			nonce = BigInt(random())
		const storage = { [word(1)]: word(balance) },
			code = `0x00${random().toString(16).padStart(8, '0')}`
		const client = rpc(() => ({
			balance: `0x${balance.toString(16)}`,
			nonce: `0x${nonce.toString(16)}`,
			code,
			storage,
		}))
		const account = await tevmGetAccount(client, { address: A })
		assert.deepEqual(account, { address: A, balance, nonce, deployedBytecode: code, storage })
		const blob = `0x0000${word(balance).slice(2)}00`,
			dumping = rpc(() => blob)
		assert.equal(await tevmDumpState(dumping), blob)
		const loading = rpc(() => true)
		assert.equal(await tevmLoadState(loading, blob), true)
		assert.deepEqual(loading.requests, [{ method: 'anvil_loadState', params: [blob] }])
	}
	for (const response of [
		null,
		[],
		false,
		{},
		{ balance: '0x', nonce: '0x0', code: '0x' },
		{ balance: '0x0', nonce: 0, code: '0x' },
		{ balance: '0x0', nonce: '0x0', code: null },
	])
		await assert.rejects(
			() =>
				tevmGetAccount(
					rpc(() => response),
					{ address: A },
				),
			/zevm_getAccount/,
		)
	const original = Object.assign(Error('state failure'), { code: -32000, data: '0xdeadbeef' })
	for (const run of [
		(client) => tevmDumpState(client),
		(client) => tevmLoadState(client, '0x00'),
		(client) => tevmGetAccount(client, { address: A }),
	])
		await assert.rejects(
			() =>
				run(
					rpc(() => {
						throw original
					}),
				),
			(e) => e === original,
		)
})

test('snapshot fallback: ordered stateful calls restore overrides and impersonation; nested cleanup errors retain both causes', async () => {
	for (const fault of ['none', 'execution', 'stop', 'both', 'snapshot']) {
		let state = 5,
			saved,
			impersonating = false,
			sent = 0
		const execution = Object.assign(Error('provider disconnected'), { code: -32005 })
		const stop = Error('cannot stop impersonation')
		const client = rpc(({ method, params }) => {
			if (method === 'eth_simulateV1') throw Object.assign(Error('not found'), { code: -32601 })
			if (method === 'eth_accounts') return [B]
			if (method === 'evm_snapshot') {
				saved = state
				return '0x1'
			}
			if (method === 'anvil_dropAllTransactions') return null
			if (method === 'anvil_setStorageAt') {
				state = Number(BigInt(params[2]))
				return null
			}
			if (method === 'eth_call') return word(state)
			if (method === 'anvil_impersonateAccount') {
				impersonating = true
				return null
			}
			if (method === 'eth_sendTransaction') {
				sent++
				if (['execution', 'both'].includes(fault)) throw execution
				state++
				return word(sent)
			}
			if (method === 'eth_getTransactionReceipt') return { status: '0x1', gasUsed: '0x7', logs: [] }
			if (method === 'anvil_stopImpersonatingAccount') {
				if (['stop', 'both'].includes(fault)) throw stop
				impersonating = false
				return null
			}
			if (method === 'evm_revert') {
				if (fault === 'snapshot') return false
				state = saved
				impersonating = false
				return true
			}
			throw Error(method)
		})
		const run = () =>
			tevmSimulate(client, {
				calls: [
					{ from: A, to: B },
					{ from: A, to: B },
				],
				stateOverride: { [B]: { stateDiff: { '0x1': '0xa' } } },
				trace: false,
			})
		if (fault === 'none') {
			const result = await run()
			assert.deepEqual(
				result.calls.map((c) => c.returnData),
				[word(10), word(11)],
			)
			assert.equal(result.totalGasUsed, 14n)
			assert.equal(sent, 2)
		} else
			await assert.rejects(run, (e) => {
				if (fault === 'execution') assert.equal(e, execution)
				if (fault === 'stop') assert.equal(e, stop)
				if (fault === 'both') {
					assert.ok(e instanceof AggregateError)
					assert.deepEqual(e.errors, [execution, stop])
				}
				if (fault === 'snapshot') assert.match(e.message, /Failed to revert snapshot/)
				return true
			})
		if (fault !== 'snapshot') {
			assert.equal(state, 5)
			assert.equal(impersonating, false)
		}
		assert.equal(client.requests.at(-1).method, 'evm_revert')
	}
	const client = rpc(({ method }) => {
		if (method === 'eth_simulateV1') throw Object.assign(Error('missing'), { code: -32601 })
		throw Error('unexpected mutation')
	})
	await assert.rejects(
		() => tevmSimulate(client, { calls: [{ from: A }], stateOverride: { [B]: { state: {} } } }),
		/Full storage replacement/,
	)
	assert.deepEqual(
		client.requests.map((r) => r.method),
		['eth_simulateV1'],
	)
})

const { tevmContract } = await load('tevmContract')
const { tevmDeploy } = await load('tevmDeploy')
const { tevmMine } = await load('tevmMine')
const { traceSimulateCall } = await load('traceSimulateCall')

test('contract and deployment: ABI calldata, runtime code and creation bytecode survive adapters with zero-value inputs', async () => {
	const abi = parseAbi(['function number(uint256 n) view returns (uint256)'])
	const client = rpc(() => word(123))
	const result = await tevmContract(client, {
		address: B,
		abi,
		functionName: 'number',
		args: [0n],
		code: '0x600000',
		value: 0n,
	})
	assert.equal(result.data, 123n)
	assert.equal(result.rawData, word(123))
	const call = client.requests[0]
	assert.equal(call.params[0].data.length, 74)
	assert.equal(call.params[0].data.slice(10), word(0).slice(2))
	assert.equal(call.params[0].value, '0x0')
	assert.deepEqual(call.params[2], { [B]: { code: '0x600000' } })
	const pending = rpc(({ method }) => {
		if (method === 'eth_sendTransaction') return word(10)
		throw Error('unexpected receipt lookup')
	})
	assert.deepEqual(await tevmDeploy(pending, { bytecode: '0x600000', from: A, addToMempool: true }), {
		rawData: '0x',
		txHash: word(10),
	})
	assert.deepEqual(pending.requests, [{ method: 'eth_sendTransaction', params: [{ from: A, data: '0x600000' }] }])
	const mined = rpc(({ method }) =>
		method === 'eth_sendTransaction' ? word(10) : { status: '0x1', contractAddress: B },
	)
	assert.equal((await tevmDeploy(mined, { bytecode: '0x600000', from: A })).createdAddress, B)
	for (const field of ['to', 'data', 'code']) {
		const forbidden = rpc(() => {
			throw Error('must not execute')
		})
		await assert.rejects(() => tevmDeploy(forbidden, { bytecode: '0x00', [field]: B }), TypeError)
		assert.equal(forbidden.requests.length, 0)
	}
})

test('mining and setters: defaults, explicit zero and false-return failures preserve exact sequencing', async () => {
	const client = rpc(() => null)
	await tevmMine(client)
	await tevmMine(client, { blocks: 0, interval: 0 })
	assert.deepEqual(client.requests, [
		{ method: 'anvil_mine', params: ['0x1', '0x1'] },
		{ method: 'anvil_mine', params: ['0x0', '0x0'] },
	])
	for (let failureAt = 1; failureAt <= 4; failureAt++) {
		const failed = rpc((_request, count) => (count === failureAt ? false : null))
		await assert.rejects(
			() =>
				tevmSetAccount(failed, {
					address: A,
					balance: 0n,
					nonce: 0n,
					deployedBytecode: '0x',
					storage: { '0x0': '0x0' },
				}),
			/rejected update/,
		)
		assert.deepEqual(
			failed.requests.map((r) => r.method),
			['anvil_setBalance', 'anvil_setNonce', 'anvil_setCode', 'anvil_setStorageAt'].slice(0, failureAt),
		)
	}
})

test('trace concurrency: both requests start before either settles and method-not-found disables repeated fallback probes', async () => {
	const pending = [],
		state = { enabled: true }
	const client = rpc((request) => new Promise((resolve) => pending.push({ request, resolve })))
	const running = traceSimulateCall(client, { from: A, to: B, value: 0n }, '0x0', { [B]: { code: '0x00' } }, state)
	assert.equal(pending.length, 2)
	assert.deepEqual(
		pending.map((p) => p.request.params[2].tracer),
		['prestateTracer', 'callTracer'],
	)
	const prestate = { pre: { [B]: { balance: '0x0' } }, post: {} },
		trace = { type: 'CALL', output: '0x00' }
	pending[1].resolve(trace)
	pending[0].resolve(prestate)
	assert.deepEqual(await running, { stateDiff: prestate, callTrace: trace })
	assert.equal(state.enabled, true)
	const unsupported = rpc(() => {
		throw Object.assign(Error('wrapped'), { code: -1, cause: { code: -32601 } })
	})
	assert.deepEqual(await traceSimulateCall(unsupported, { from: A }, 'latest', undefined, state), {
		stateDiff: null,
		callTrace: null,
	})
	assert.equal(state.enabled, false)
	const structLogs = rpc(() => ({ structLogs: [], gas: 0 }))
	assert.deepEqual(await traceSimulateCall(structLogs, { from: A }, 'latest'), { stateDiff: null, callTrace: null })
})

test('deal probe model: 256 seeded packed masks cannot pass both complementary full-word probes', () => {
	const full = (1n << 256n) - 1n,
		aa = BigInt(`0x${'aa'.repeat(32)}`),
		bb = BigInt(`0x${'55'.repeat(32)}`)
	assert.equal(aa | bb, full)
	assert.equal(aa & bb, 0n)
	const passes = (mask) => (aa & mask) === aa && (bb & mask) === bb
	assert.equal(passes(full), true)
	for (let bit = 0n; bit < 256n; bit++) assert.equal(passes(full ^ (1n << bit)), false)
	for (let i = 0; i < 256; i++) {
		let mask = 0n
		for (let limb = 0; limb < 8; limb++) mask = (mask << 32n) | BigInt(random())
		assert.equal(passes(mask), mask === full)
	}
})

test('revert decoding: standard reason, panic and truncated ABI errors preserve original wire data', () => {
	for (const [abi, errorName, args, field, expected] of [
		[parseAbi(['error Error(string)']), 'Error', ['denied\u0000tail'], 'reason', 'denied\u0000tail'],
		[parseAbi(['error Panic(uint256)']), 'Panic', [0x11n], 'panicCode', 0x11n],
	]) {
		const data = encodeErrorResult({ abi, errorName, args })
		const decoded = decodeSimulateRevert('execution reverted', data, abi)
		assert.equal(decoded[field], expected)
		assert.equal(decoded.data, data)
		assert.deepEqual(decoded.args, args)
		for (let length = 10; length < data.length; length += 2) {
			const truncated = data.slice(0, length),
				result = decodeSimulateRevert('backend diagnostic', truncated, abi)
			assert.equal(result.message, 'backend diagnostic')
			assert.equal(result.data, truncated)
		}
	}
})

test('validation: invalid sender/calldata/override inputs fail before any mutating RPC and empty bundles remain empty', async () => {
	for (const call of [
		{ from: A, data: '0x1' },
		{ from: A, args: [1n] },
		{ from: A, functionName: 'missing' },
	]) {
		const client = rpc(() => {
			throw Error('must validate before RPC')
		})
		await assert.rejects(() => tevmSimulate(client, { calls: [call] }), TypeError)
		assert.equal(client.requests.length, 0)
	}
	const noAccounts = rpc(() => [])
	await assert.rejects(() => tevmSimulate(noAccounts, { calls: [{ to: B }] }), /No accounts available/)
	assert.deepEqual(noAccounts.requests, [{ method: 'eth_accounts' }])
	for (const override of [null, [], false, '0x']) {
		const client = rpc(() => {
			throw Error('must not call')
		})
		await assert.rejects(() => tevmCall(client, { stateOverride: override }), TypeError)
		assert.equal(client.requests.length, 0)
	}
	const empty = rpc(() => [{ calls: [] }])
	const { executionId, ...result } = await tevmSimulate(empty, { calls: [] })
	assert.match(executionId, /^0x[\da-f]{32}$/)
	assert.deepEqual(result, {
		success: true,
		calls: [],
		assetChanges: [],
		stateDiff: null,
		callTrace: null,
		totalGasUsed: 0n,
	})
	assert.equal(empty.requests.length, 1)
})

import './replay.node.mjs'

import './fragments.node.mjs'
