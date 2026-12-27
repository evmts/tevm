import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const { decodeFunctionResult, encodeFunctionResult, getAddress, parseAbi } = await import('viem')

const source = new URL('../../src/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('./replay-manifest.json', import.meta.url), 'utf8'))
const blob = (text) =>
	createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0`)
		.update(text)
		.digest('hex')
const historicalUrls = new Map()
// Historical files are byte-exact reverse applications of the supplied diff, checked against
// both index blob IDs. Only imports are relocated at execution time; unchanged dependencies
// execute from current source. This is selected-module replay, not a historical node checkout.
function historicalUrl(name) {
	if (historicalUrls.has(name)) return historicalUrls.get(name)
	const original = readFileSync(new URL(`./pre-87b59181/${name}.txt`, import.meta.url), 'utf8')
	assert.equal(blob(original), manifest[name].beforeBlob)
	// Optional audit verifies the selected snapshot; normal CI permits production evolution.
	if (process.env.TEVM_ACTIONS_VERIFY_SNAPSHOT === '1')
		assert.equal(blob(readFileSync(new URL(name, source), 'utf8')), manifest[name].afterBlob)
	const relocated = original
		.replaceAll("from 'viem'", `from '${import.meta.resolve('viem')}'`)
		.replace(/from '(\.\/[^']+\.js)'/g, (_, relative) => {
			const dependency = relative.slice(2)
			return `from '${manifest[dependency] ? historicalUrl(dependency) : new URL(dependency, source).href}'`
		})
	const url = `data:text/javascript;base64,${Buffer.from(relocated).toString('base64')}`
	historicalUrls.set(name, url)
	return url
}
test('historical fixture integrity: every reconstructed module retains its exact before blob', () => {
	for (const [name, metadata] of Object.entries(manifest)) {
		const original = readFileSync(new URL(`./pre-87b59181/${name}.txt`, import.meta.url), 'utf8')
		assert.equal(blob(original), metadata.beforeBlob)
		if (process.env.TEVM_ACTIONS_VERIFY_SNAPSHOT === '1')
			assert.equal(blob(readFileSync(new URL(name, source), 'utf8')), metadata.afterBlob)
	}
})
const current = (name) => import(new URL(name, source))
const previous = (name) => import(historicalUrl(name))
const A = `0x${'ab'.repeat(20)}`
const B = `0x${'cd'.repeat(20)}`
const NATIVE = `0x${'ee'.repeat(20)}`
const word = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`
const topic = (address) => `0x${'0'.repeat(24)}${address.slice(2)}`
const transfer = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const outcome = (logs, success = true) => ({ success, logs })
const call = { from: A, to: B, value: 7n }

test('exact replay 87b59181: native log partition, pseudo-address ERC721 and fallback value do not conflate', async () => {
	const now = (await current('extractAssetChanges.js')).extractAssetChanges
	const old = (await previous('extractAssetChanges.js')).extractAssetChanges
	for (let i = 0; i < 256; i++) {
		const amount = BigInt(i * 65537)
		const native = { address: NATIVE, topics: [transfer, topic(A), topic(B)], data: word(amount) }
		const nft = { ...native, topics: [...native.topics, word(i)], data: '0x' }
		const token = { ...native, address: B }
		const logs = [token, native, nft]
		const result = now(call, outcome(logs), true)
		assert.deepEqual(result.logs, [token, nft])
		assert.deepEqual(
			result.changes.map((change) => change.type),
			['erc20', 'native', 'erc721'],
		)
		assert.equal(result.changes[1].amount, amount)
		assert.equal(result.changes[2].tokenId, BigInt(i))
		assert.equal(result.changes[2].token, getAddress(NATIVE))
		const untraced = now(call, outcome(logs), false)
		assert.deepEqual(untraced.logs, logs)
		assert.deepEqual(
			untraced.changes.map((change) => change.type),
			['native', 'erc20', 'erc20', 'erc721'],
		)
		assert.equal(untraced.changes[0].amount, 7n)
		// The exact old implementation mislabels pseudo-address logs even without tracing,
		// and drops the pseudo-address NFT when its data is empty.
		assert.deepEqual(
			old(call, outcome(logs), false).map((change) => change.type),
			['erc20', 'native'],
		)
		assert.deepEqual(now(call, outcome(logs, false), true), { changes: [], logs })
	}
})

test('exact replay 87b59181: noncanonical address topics are ignored while raw logs survive', async () => {
	const now = (await current('extractAssetChanges.js')).extractAssetChanges
	const old = (await previous('extractAssetChanges.js')).extractAssetChanges
	for (let bit = 0; bit < 96; bit++) {
		const malformed = word((1n << BigInt(160 + bit)) | BigInt(A))
		for (const index of [1, 2]) {
			const log = { address: B, topics: [transfer, topic(A), topic(B)], data: word(42) }
			log.topics[index] = malformed
			assert.deepEqual(now({ from: A }, outcome([log]), true), { changes: [], logs: [log] })
			assert.equal(old({ from: A }, outcome([log])).length, 1)
		}
	}
})

const simulationClient = (returnData) => ({
	async request(request) {
		assert.equal(request.method, 'eth_simulateV1')
		assert.doesNotThrow(() => JSON.stringify(request))
		return [{ calls: [{ status: '0x1', returnData, gasUsed: '0x21', logs: [] }] }]
	},
})
test('exact replay 87b59181: malformed ABI outputs retain raw bytes, valid outputs decode, caller mistakes still throw', async () => {
	const now = (await current('tevmSimulate.js')).tevmSimulate
	const old = (await previous('tevmSimulate.js')).tevmSimulate
	const cases = [
		['uint256', '0x'],
		['uint256', '0x01'],
		['bool', word(2)],
		['string', word(4096)],
		['uint256[]', `${word(32)}${word(4096).slice(2)}`],
		['(uint256,bool)', word(1)],
	]
	for (const [type, bytes] of cases) {
		const abi = parseAbi([`function value() view returns (${type})`])
		const params = { calls: [{ from: A, to: B, abi, functionName: 'value' }], trace: false }
		await assert.rejects(old(simulationClient(bytes), params))
		const result = await now(simulationClient(bytes), params)
		assert.equal(result.success, true)
		assert.equal(result.calls[0].returnData, bytes)
		assert.equal(result.calls[0].gasUsed, 33n)
		assert.equal('result' in result.calls[0], false)
		assert.deepEqual(result.calls[0].logs, [])
	}
	const abi = parseAbi(['function value() view returns (uint256)'])
	for (const n of [0n, 1n, (1n << 256n) - 1n]) {
		const bytes = encodeFunctionResult({ abi, functionName: 'value', result: n })
		const params = { calls: [{ from: A, to: B, abi, functionName: 'value' }], trace: false }
		assert.equal((await now(simulationClient(bytes), params)).calls[0].result, n)
		assert.equal((await old(simulationClient(bytes), params)).calls[0].result, n)
	}
	// Supplying raw calldata bypasses encoding and exercises the decoder's caller-error path.
	await assert.rejects(
		now(simulationClient(word(1)), {
			calls: [{ from: A, to: B, abi, functionName: 'absent', data: '0x' }],
			trace: false,
		}),
		/not found/,
	)
})

test('exact replay 87b59181: halted nonbalance candidates continue discovery; transport failures abort unchanged', async () => {
	const now = (await current('findErc20BalanceSlot.js')).findErc20BalanceSlot
	const old = (await previous('findErc20BalanceSlot.js')).findErc20BalanceSlot
	const currentHalt = (await current('isExecutionRevert.js')).isExecutionRevert
	const oldHalt = (await previous('isExecutionRevert.js')).isExecutionRevert
	const wrong = word(5),
		right = word(9)
	for (const message of [
		'out of gas',
		'invalid opcode',
		'return data out of bounds',
		'contract creation code storage out of gas',
	]) {
		for (const code of [-32000, -32015]) {
			const halt = Object.assign(new Error(message), { code })
			assert.equal(currentHalt(halt), true)
			assert.equal(oldHalt(halt), false)
			const requests = []
			const client = {
				async request(request) {
					requests.push(JSON.parse(JSON.stringify(request)))
					if (request.method === 'eth_createAccessList')
						return { accessList: [{ address: B, storageKeys: [wrong, right] }] }
					assert.equal(request.method, 'eth_call')
					const diff = request.params[2]?.[B]?.stateDiff
					if (!diff) return word(0)
					if (diff[wrong]) throw halt
					return diff[right]
				},
			}
			await assert.rejects(old(client, { erc20: B, address: A }), (error) => error === halt)
			requests.length = 0
			assert.equal(await now(client, { erc20: B, address: A }), right)
			assert.equal(requests.length, 5) // baseline, access list, bad candidate, two proof words
			assert.equal(
				requests.some((request) => request.method === 'anvil_setStorageAt'),
				false,
			)
		}
	}
	const infrastructure = Object.assign(new Error('connection reset'), { code: -32000 })
	await assert.rejects(
		now(
			{
				request: async () => {
					throw infrastructure
				},
			},
			{ erc20: B, address: A },
		),
		(error) => error === infrastructure,
	)
})

test('exact replay 87b59181: all byte truncations of nested ABI outputs preserve success and raw output', async () => {
	const now = (await current('tevmSimulate.js')).tevmSimulate
	const old = (await previous('tevmSimulate.js')).tevmSimulate
	const outputs = [
		['string', 'historical\u0000output'],
		['bytes', '0x00112233445566778899'],
		['uint256[]', [0n, 1n, 1n << 255n]],
		['(uint256,bool)', [123n, true]],
		['(string,uint256[])', ['abc', [7n, 8n]]],
	]
	let malformed = 0,
		valid = 0
	for (const [type, value] of outputs) {
		const abi = parseAbi([`function value() view returns (${type})`])
		const encoded = encodeFunctionResult({ abi, functionName: 'value', result: value })
		const params = { calls: [{ from: A, to: B, abi, functionName: 'value' }], trace: false }
		for (let length = 2; length <= encoded.length; length += 2) {
			const bytes = encoded.slice(0, length)
			let decoded,
				decodeFailed = false
			try {
				decoded = decodeFunctionResult({ abi, functionName: 'value', data: bytes })
			} catch {
				decodeFailed = true
			}
			const result = await now(simulationClient(bytes), params)
			assert.equal(result.success, true)
			assert.equal(result.calls[0].returnData, bytes)
			assert.equal(result.totalGasUsed, 33n)
			if (decodeFailed) {
				malformed++
				assert.equal('result' in result.calls[0], false)
				await assert.rejects(old(simulationClient(bytes), params))
			} else {
				valid++
				assert.deepEqual(result.calls[0].result, decoded)
				assert.deepEqual((await old(simulationClient(bytes), params)).calls[0].result, decoded)
			}
		}
	}
	assert.ok(malformed > 300)
	assert.ok(valid > 5)
})
