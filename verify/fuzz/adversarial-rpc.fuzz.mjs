#!/usr/bin/env node
// Multi-seed adversarial JSON-RPC and state fuzzer for the native engine behind `createZevmEngine`.
//
// Each seed drives one engine with hostile input and checks three properties after every step:
//
//   1. Robustness. A hostile payload gets a well-formed JSON-RPC answer. The engine never
//      throws a non-RPC error, never hangs, and stays usable.
//   2. No state change on rejection. A payload whose every answer is an error, and any
//      read-only request, leaves balances, nonces, code, storage, and the block number of
//      the tracked accounts exactly as they were.
//   3. Conservation. A canary transfer moves exactly `value` to the recipient, costs the
//      sender exactly `value + gasUsed * effectiveGasPrice`, uses exactly 21000 gas, raises
//      the nonce by one, and pays the coinbase `gasUsed * (effectiveGasPrice - baseFee)`.
//      A snapshot followed by random writes and `evm_revert` restores the full fingerprint.
//
// Usage: node verify/fuzz/adversarial-rpc.fuzz.mjs [--seeds 1,2,3] [--iterations N] [--json FILE]
// Replay one failure with the seed it prints.
import { writeFileSync } from 'node:fs'

const { createZevmEngine } = await import(new URL('../../packages/node/src/index.js', import.meta.url).href)

const args = process.argv.slice(2)
const option = (name, fallback) => {
	const index = args.indexOf(`--${name}`)
	return index === -1 ? fallback : args[index + 1]
}
const seeds = String(option('seeds', process.env.TEVM_ADVERSARIAL_SEEDS ?? '1,2,3,4,5,6,7,8'))
	.split(',')
	.map(Number)
const iterations = Number(option('iterations', process.env.TEVM_ADVERSARIAL_ITERATIONS ?? 600))
const jsonFile = option('json', undefined)
const SEED_TIMEOUT_MS = 240_000

const MINER = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266'
const SENDER = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'
const RECIPIENT = `0x${'00'.repeat(19)}b1`
const PLAIN = ['a1', 'a2', 'a3'].map((suffix) => `0x${'00'.repeat(19)}${suffix}`)
const CONTRACT = `0x${'00'.repeat(19)}c1`
const TRACKED = [MINER, SENDER, RECIPIENT, ...PLAIN, CONTRACT]
const SLOTS = [0n, 1n, 7n]
const GAS_PRICE = 0x77359400n
const TRANSFER_GAS = 21_000n
const STORE = '0x366020146019573660401460265760005460005260206000fd5b6000355460005260206000f35b6020356000355500'
const q = (value) => `0x${value.toString(16)}`
const word = (value) => `0x${value.toString(16).padStart(64, '0')}`

const prng = (seed) => {
	let s = seed >>> 0
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0
		let t = s
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
	const int = (n) => Math.floor(next() * n)
	return { next, int, pick: (items) => items[int(items.length)], chance: (p) => next() < p }
}

const READ_METHODS = new Set([
	'eth_getBalance',
	'eth_getTransactionCount',
	'eth_getCode',
	'eth_getStorageAt',
	'eth_blockNumber',
	'eth_chainId',
	'eth_call',
	'eth_getBlockByNumber',
	'eth_getTransactionReceipt',
	'eth_estimateGas',
	'web3_sha3',
	'web3_clientVersion',
	'net_version',
])
// Writes aimed at the plain accounts and the contract only, so the canary accounts keep their funds.
// Block-production settings and fork resets are left out: they change the block number on their own.
const WRITE_METHODS = [
	'anvil_setBalance',
	'anvil_setNonce',
	'anvil_setCode',
	'anvil_setStorageAt',
	'anvil_impersonateAccount',
	'anvil_stopImpersonatingAccount',
	'evm_revert',
	'eth_sendTransaction',
	'eth_sendRawTransaction',
]
const UNKNOWN_METHODS = [
	'eth_nope',
	'',
	'anvil_',
	'ETH_CHAINID',
	'eth_chainId ',
	'rpc.discover',
	'__proto__',
	'constructor',
	'toString',
	'eth_chainId\u0000',
	'🦊',
]

const hostileValue = (r) =>
	r.pick([
		'0x',
		'0xzz',
		'0x0g',
		'0X1',
		'1',
		'-0x1',
		'0x-1',
		' 0x1',
		'0x1 ',
		'0x00000001',
		`0x${'f'.repeat(65)}`,
		`0x${'f'.repeat(64)}`,
		`0x1${'0'.repeat(64)}`,
		'latest',
		'',
		null,
		true,
		false,
		0,
		-1,
		1.5,
		1e21,
		Number.MAX_SAFE_INTEGER,
		[],
		{},
		[['0x1']],
		{ toString: 1 },
		`0x${'00'.repeat(19)}`,
		`0x${'00'.repeat(21)}`,
		`0x${'00'.repeat(20)}`,
		'0x7099',
		'null',
		'\u0000',
		'0x\u0000',
	])
const hostileParams = (r) => {
	const target = r.chance(0.8) ? r.pick([...PLAIN, CONTRACT]) : hostileValue(r)
	const count = r.int(5)
	const params = Array.from({ length: count }, (_, index) => (index === 0 && r.chance(0.7) ? target : hostileValue(r)))
	return r.chance(0.08) ? r.pick([null, 'params', 7, { address: target }]) : params
}
const hostileRequest = (r) => {
	const kind = r.next()
	const method = kind < 0.45 ? r.pick(WRITE_METHODS) : kind < 0.8 ? r.pick([...READ_METHODS]) : r.pick(UNKNOWN_METHODS)
	const request = {
		jsonrpc: '2.0',
		id: r.pick([1, 0, -1, 'id', null, 1.5, 2 ** 53, '', [], {}]),
		method,
		params: hostileParams(r),
	}
	if (r.chance(0.1)) request.jsonrpc = r.pick(['1.0', 2, null, '2'])
	if (r.chance(0.08)) delete request.id
	if (r.chance(0.05)) request.method = r.pick([1, null, [], {}, true])
	if (r.chance(0.05)) delete request.params
	return request
}
const hostileText = (r) => {
	const valid = JSON.stringify(hostileRequest(r))
	return r.pick([
		() => valid.slice(0, r.int(valid.length)),
		() => `${valid}${r.pick(['}', ']', ',', 'x', '\n{', valid])}`,
		() => valid.replace(/"/g, r.pick(["'", '', '\\"'])),
		() => `${valid.slice(0, 5)}\u0000${valid.slice(5)}`,
		() => `﻿${valid}`,
		() =>
			r.pick([
				'',
				' ',
				'null',
				'true',
				'42',
				'"text"',
				'[]',
				'{}',
				'[[]]',
				'[1,2,3]',
				'[null]',
				'{"jsonrpc":"2.0"}',
				'undefined',
				'NaN',
				'{',
				'[',
				'\\',
				'\u0000',
			]),
		() => '['.repeat(1 + r.int(3000)),
		() => `${'['.repeat(200)}${']'.repeat(200)}`,
		() => `{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[${'1,'.repeat(r.int(2000))}1]}`,
		() => `{"jsonrpc":"2.0","id":1,"method":"${'a'.repeat(1 + r.int(5000))}"}`,
		() => `[${Array.from({ length: 1 + r.int(20) }, () => JSON.stringify(hostileRequest(r))).join(',')}]`,
		() => `{"jsonrpc":"2.0","id":1e999,"method":"eth_chainId"}`,
		() => `{"jsonrpc":"2.0","id":1,"method":"eth_chainId","method":"anvil_setBalance","params":["${PLAIN[0]}","0x1"]}`,
	])()
}

class Failure extends Error {}
const fail = (message, detail) => {
	throw new Failure(`${message}\n${JSON.stringify(detail, null, 2)}`)
}

/** Returns true only when `rawPayload` parses as a valid JSON-RPC notification (or batch of pure notifications). */
const isNotificationOnlyPayload = (rawPayload) => {
	try {
		const parsed = JSON.parse(rawPayload)
		const isValidNotif = (item) =>
			item !== null &&
			typeof item === 'object' &&
			!Array.isArray(item) &&
			item.jsonrpc === '2.0' &&
			typeof item.method === 'string' &&
			!('id' in item)
		if (Array.isArray(parsed)) return parsed.length > 0 && parsed.every(isValidNotif)
		return isValidNotif(parsed)
	} catch {
		return false
	}
}

/** Every answer in a raw response must be a JSON-RPC 2.0 object with exactly one of result and error. */
const checkAnswers = (text, payload, rawPayload) => {
	if (text === null || text === undefined || text === '') {
		if (!isNotificationOnlyPayload(rawPayload)) {
			fail('rpc() returned an empty response for a non-notification payload', { payload, text })
		}
		return []
	}
	if (typeof text !== 'string') fail('rpc() returned a non-string', { payload, text })
	let parsed
	try {
		parsed = JSON.parse(text)
	} catch {
		fail('rpc() returned text that is not JSON', { payload, text })
	}
	const answers = Array.isArray(parsed) ? parsed : [parsed]
	for (const answer of answers) {
		if (answer === null || typeof answer !== 'object' || answer.jsonrpc !== '2.0')
			fail('answer is not a JSON-RPC 2.0 object', { payload, answer })
		if ('result' in answer === 'error' in answer)
			fail('answer must carry exactly one of result and error', { payload, answer })
		if ('error' in answer && (!Number.isInteger(answer.error?.code) || typeof answer.error?.message !== 'string'))
			fail('error must have an integer code and a string message', { payload, answer })
	}
	return answers
}

const runSeed = async (seed, signal) => {
	const r = prng(seed)
	const engine = createZevmEngine()
	try {
		await engine.ready()
		const request = (method, params = []) => engine.request({ method, params })
		const counts = {
			hostileRaw: 0,
			hostileStructured: 0,
			canaries: 0,
			snapshotRounds: 0,
			rejected: 0,
			accepted: 0,
			stateChecks: 0,
		}

		const fingerprint = async () => {
			const parts = [await request('eth_blockNumber')]
			for (const address of TRACKED) {
				parts.push(await request('eth_getBalance', [address, 'latest']))
				parts.push(await request('eth_getTransactionCount', [address, 'latest']))
				parts.push(await request('eth_getCode', [address, 'latest']))
			}
			for (const slot of SLOTS) parts.push(await request('eth_getStorageAt', [CONTRACT, word(slot), 'latest']))
			counts.stateChecks++
			return parts.join('|')
		}

		await request('anvil_setBalance', [SENDER, q(10n ** 24n)])
		await request('anvil_setCode', [CONTRACT, STORE])
		await request('anvil_setStorageAt', [CONTRACT, word(7n), word(0xabcdefn)])
		let state = await fingerprint()

		const canary = async () => {
			const value = BigInt(1 + r.int(1_000_000))
			const before = {
				sender: BigInt(await request('eth_getBalance', [SENDER, 'latest'])),
				recipient: BigInt(await request('eth_getBalance', [RECIPIENT, 'latest'])),
				miner: BigInt(await request('eth_getBalance', [MINER, 'latest'])),
				nonce: BigInt(await request('eth_getTransactionCount', [SENDER, 'latest'])),
				block: BigInt(await request('eth_blockNumber')),
			}
			const hash = await request('eth_sendTransaction', [
				{ from: SENDER, to: RECIPIENT, value: q(value), gas: q(TRANSFER_GAS), gasPrice: q(GAS_PRICE) },
			])
			let receipt = await request('eth_getTransactionReceipt', [hash])
			if (receipt === null) {
				await request('evm_mine', [])
				receipt = await request('eth_getTransactionReceipt', [hash])
			}
			if (receipt === null) fail('canary transfer was never mined', { seed, hash })
			const gasUsed = BigInt(receipt.gasUsed)
			const price = BigInt(receipt.effectiveGasPrice)
			const block = await request('eth_getBlockByNumber', [receipt.blockNumber, false])
			const after = {
				sender: BigInt(await request('eth_getBalance', [SENDER, 'latest'])),
				recipient: BigInt(await request('eth_getBalance', [RECIPIENT, 'latest'])),
				miner: BigInt(await request('eth_getBalance', [MINER, 'latest'])),
				nonce: BigInt(await request('eth_getTransactionCount', [SENDER, 'latest'])),
				block: BigInt(await request('eth_blockNumber')),
			}
			const detail = {
				seed,
				value: q(value),
				receipt,
				before: Object.fromEntries(Object.entries(before).map(([k, v]) => [k, q(v)])),
				after: Object.fromEntries(Object.entries(after).map(([k, v]) => [k, q(v)])),
			}
			if (receipt.status !== '0x1') fail('canary transfer failed', detail)
			if (gasUsed !== TRANSFER_GAS) fail('a plain transfer must use exactly 21000 gas', detail)
			if (price !== GAS_PRICE) fail('a legacy transfer pays its gasPrice', detail)
			if (after.sender !== before.sender - value - gasUsed * price) fail('sender balance is not conserved', detail)
			if (after.recipient !== before.recipient + value) fail('recipient did not receive exactly the value', detail)
			if (after.nonce !== before.nonce + 1n) fail('sender nonce did not rise by one', detail)
			if (after.block <= before.block) fail('the block number did not advance', detail)
			if (block.transactions.length === 1 && block.miner?.toLowerCase() === MINER) {
				const baseFee = BigInt(block.baseFeePerGas ?? '0x0')
				if (after.miner !== before.miner + gasUsed * (price - baseFee))
					fail('coinbase fee is not conserved', { ...detail, baseFee: q(baseFee) })
			}
			counts.canaries++
			state = await fingerprint()
		}

		const snapshotRound = async () => {
			const id = await request('evm_snapshot')
			const writes = 1 + r.int(5)
			for (let i = 0; i < writes; i++) {
				const kind = r.int(5)
				if (kind === 0) await request('anvil_setBalance', [r.pick(TRACKED), q(BigInt(r.int(2 ** 31)))])
				else if (kind === 1)
					await request('anvil_setStorageAt', [CONTRACT, word(r.pick(SLOTS)), word(BigInt(r.int(2 ** 31)))])
				else if (kind === 2) await request('anvil_setNonce', [r.pick(PLAIN), q(BigInt(r.int(1000)))])
				else if (kind === 3) await request('anvil_setCode', [r.pick(PLAIN), r.pick(['0x', '0x00', STORE])])
				else await request('anvil_mine', [q(BigInt(1 + r.int(3)))])
			}
			const reverted = await request('evm_revert', [id])
			if (reverted !== true) fail('evm_revert of a live snapshot must return true', { seed, id, reverted })
			const restored = await fingerprint()
			if (restored !== state)
				fail('evm_revert did not restore the tracked state', { seed, id, before: state, after: restored })
			const again = await request('evm_revert', [id]).catch((error) => error)
			if (again === true) fail('a consumed snapshot must not revert twice', { seed, id })
			if ((await fingerprint()) !== state) fail('a stale evm_revert changed state', { seed, id })
			counts.snapshotRounds++
		}

		for (let i = 0; i < iterations; i++) {
			if (signal?.aborted) break
			const step = r.next()
			if (step < 0.08) {
				await canary()
				continue
			}
			if (step < 0.14) {
				await snapshotRound()
				continue
			}
			if (step < 0.6) {
				// Raw path: arbitrary text.
				const payload = hostileText(r)
				let text
				try {
					text = await engine.rpc(payload)
				} catch (error) {
					fail('rpc() threw on a hostile payload', { seed, payload: payload.slice(0, 400), error: String(error) })
				}
				const answers = checkAnswers(text, payload.slice(0, 400), payload)
				counts.hostileRaw++
				const allErrors = answers.length > 0 && answers.every((answer) => 'error' in answer)
				const after = await fingerprint()
				if (allErrors) {
					counts.rejected++
					if (after !== state)
						fail('a rejected payload changed state', {
							seed,
							payload: payload.slice(0, 400),
							text: String(text).slice(0, 400),
							before: state,
							after,
						})
				} else counts.accepted++
				state = after
				continue
			}
			// Structured path: one hostile request object.
			const hostile = hostileRequest(r)
			const method = typeof hostile.method === 'string' ? hostile.method : 'eth_chainId'
			let outcome
			try {
				outcome = { result: await engine.request({ method, params: hostile.params }) }
			} catch (error) {
				if (!Number.isInteger(error?.code) && !(error instanceof TypeError))
					fail('request() rejected with an error that has no JSON-RPC code', {
						seed,
						method,
						params: hostile.params,
						error: String(error),
					})
				outcome = { error }
			}
			counts.hostileStructured++
			const after = await fingerprint()
			const mustNotChange =
				'error' in outcome || READ_METHODS.has(method) || (method === 'evm_revert' && outcome.result !== true)
			if (mustNotChange) {
				if ('error' in outcome) counts.rejected++
				if (after !== state)
					fail('a rejected or read-only request changed state', {
						seed,
						method,
						params: hostile.params,
						outcome: String(outcome.error ?? JSON.stringify(outcome.result)),
						before: state,
						after,
					})
			} else counts.accepted++
			state = after
		}
		// The engine is still usable after the whole run.
		if (!signal?.aborted) await canary()
		return counts
	} finally {
		await engine.close().catch(() => {})
	}
}

const total = {
	seeds: 0,
	vectors: 0,
	hostileRaw: 0,
	hostileStructured: 0,
	canaries: 0,
	snapshotRounds: 0,
	rejected: 0,
	accepted: 0,
	stateChecks: 0,
}
for (const seed of seeds) {
	let timer
	const controller = new AbortController()
	const timeout = new Promise((_, reject) => {
		timer = setTimeout(() => {
			controller.abort()
			reject(new Failure(`seed ${seed} did not finish in ${SEED_TIMEOUT_MS} ms: the engine hung`))
		}, SEED_TIMEOUT_MS)
	})
	try {
		const counts = await Promise.race([runSeed(seed, controller.signal), timeout])
		for (const [key, value] of Object.entries(counts)) total[key] += value
		total.seeds++
		console.log(`seed ${seed}: ${JSON.stringify(counts)}`)
	} catch (error) {
		console.error(`FAIL seed ${seed}: ${error instanceof Failure ? error.message : (error?.stack ?? error)}`)
		console.error(`replay: node verify/fuzz/adversarial-rpc.fuzz.mjs --seeds ${seed} --iterations ${iterations}`)
		process.exit(1)
	} finally {
		clearTimeout(timer)
	}
}
total.vectors = total.hostileRaw + total.hostileStructured + total.canaries + total.snapshotRounds
if (jsonFile) writeFileSync(jsonFile, `${JSON.stringify(total, null, 2)}\n`)
console.log(
	`adversarial rpc fuzz: ${total.seeds} seeds, ${total.vectors} vectors (${total.hostileRaw} raw, ${total.hostileStructured} structured, ${total.canaries} conservation canaries, ${total.snapshotRounds} snapshot rounds), ${total.rejected} rejected without state change, ${total.stateChecks} state fingerprints, 0 failures`,
)
