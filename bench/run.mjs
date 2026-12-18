#!/usr/bin/env node
// Reproducible TEVM benchmark with a zero-tolerance parity gate.
//
// Each workload runs through four execution paths:
//
//   raw      engine.rpc(json)                 the serialized JSON-RPC path servers use
//   request  engine.request({method, params}) the structured path
//   viem     createMemoryClient().request()   a viem client over the engine transport
//   local    viem's pure JavaScript           the baseline, with no engine: a reference
//                                             model of the same state, and viem's keccak256
//
// Parity gate: every path must return the same canonical result for the same workload,
// in every round, warm and cold. One mismatch fails the run (exit 1) and no timing is
// reported as valid.
//
// Timing: rounds are interleaved. Each round runs every path once per workload, and the
// path order rotates each round, so drift in machine load spreads over all paths. Warm
// samples reuse one engine per path. Cold samples create an engine, run the workload once
// and close it, so they include engine construction.
//
// Usage: node bench/run.mjs [--rounds N] [--cold-rounds N] [--ops N] [--json FILE] [--quick]
// Requires the workspace packages to be built (`pnpm build:dist`) and the native addon.
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { arch, cpus, platform } from 'node:os'
import { pathToFileURL } from 'node:url'
import { summarize } from './stats.mjs'

const root = new URL('..', import.meta.url)
const { createZevmEngine } = await import(new URL('packages/node/src/index.js', root).href)
const { createMemoryClient } = await import(new URL('packages/memory-client/src/index.js', root).href)
const require = createRequire(new URL('packages/memory-client/package.json', root))
const { keccak256, toHex } = await import(pathToFileURL(require.resolve('viem')).href)

const args = process.argv.slice(2)
const option = (name, fallback) => {
	const index = args.indexOf(`--${name}`)
	return index === -1 ? fallback : Number(args[index + 1])
}
const quick = args.includes('--quick')
const ROUNDS = option('rounds', quick ? 6 : 40)
const COLD_ROUNDS = option('cold-rounds', quick ? 3 : 15)
const OPS = option('ops', quick ? 20 : 200)
const jsonIndex = args.indexOf('--json')
const jsonFile = jsonIndex === -1 ? undefined : args[jsonIndex + 1]

const SENDER = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'
const RECIPIENT = `0x${'00'.repeat(19)}a1`
const CONTRACT = `0x${'00'.repeat(19)}c1`
const GAS_PRICE = 0x77359400n
const TRANSFER_GAS = 21_000n
/** calldatasize == 64: sstore(word0, word1). calldatasize == 32: return sload(word0). */
const STORE = '0x366020146019573660401460265760005460005260206000fd5b6000355460005260206000f35b6020356000355500'
const q = (value) => `0x${value.toString(16)}`
const word = (value) => value.toString(16).padStart(64, '0')

/**
 * The local baseline: the state the workloads touch, held in JavaScript.
 * It answers the same requests the engine does, for the methods the workloads use.
 */
const createLocalModel = () => {
	/** @type {Map<string, bigint>} */
	const balances = new Map()
	/** @type {Map<string, bigint>} */
	const storage = new Map()
	/** @type {{balances: Map<string, bigint>, storage: Map<string, bigint>}[]} */
	const snapshots = []
	const balance = (address) => balances.get(address.toLowerCase()) ?? 0n
	return {
		request: async ({ method, params = [] }) => {
			switch (method) {
				case 'anvil_setBalance':
					balances.set(params[0].toLowerCase(), BigInt(params[1]))
					return null
				case 'anvil_setCode':
					return null
				case 'anvil_setStorageAt':
					storage.set(BigInt(params[1]).toString(), BigInt(params[2]))
					return true
				case 'eth_getBalance':
					return q(balance(params[0]))
				case 'eth_getStorageAt':
					return `0x${word(storage.get(BigInt(params[1]).toString()) ?? 0n)}`
				case 'eth_call':
					// The STORE program with a 32-byte argument returns sload(argument).
					return `0x${word(storage.get(BigInt(params[0].data).toString()) ?? 0n)}`
				case 'web3_sha3':
					return keccak256(params[0])
				case 'evm_snapshot':
					snapshots.push({ balances: new Map(balances), storage: new Map(storage) })
					return q(BigInt(snapshots.length))
				case 'evm_revert': {
					const saved = snapshots[Number(BigInt(params[0])) - 1]
					snapshots.length = Number(BigInt(params[0])) - 1
					balances.clear()
					storage.clear()
					for (const [key, value] of saved.balances) balances.set(key, value)
					for (const [key, value] of saved.storage) storage.set(key, value)
					return true
				}
				case 'bench_transfer': {
					// One legacy value transfer: the sender pays value + 21000 * gasPrice.
					const [from, to, value] = params
					balances.set(from.toLowerCase(), balance(from) - BigInt(value) - TRANSFER_GAS * GAS_PRICE)
					balances.set(to.toLowerCase(), balance(to) + BigInt(value))
					return { status: '0x1', gasUsed: q(TRANSFER_GAS) }
				}
				default:
					throw new Error(`local model has no ${method}`)
			}
		},
		close: async () => {},
	}
}

/** Send one transfer on an engine path and return the receipt fields the model predicts. */
const engineTransfer = async (request, from, to, value) => {
	const hash = await request({
		method: 'eth_sendTransaction',
		params: [{ from, to, value, gas: q(TRANSFER_GAS), gasPrice: q(GAS_PRICE) }],
	})
	let receipt = await request({ method: 'eth_getTransactionReceipt', params: [hash] })
	if (receipt === null) {
		await request({ method: 'evm_mine', params: [] })
		receipt = await request({ method: 'eth_getTransactionReceipt', params: [hash] })
	}
	return { status: receipt.status, gasUsed: receipt.gasUsed }
}

/** @type {Record<string, () => Promise<{request: (r: {method: string, params?: unknown[]}) => Promise<any>, close: () => Promise<void>}>>} */
const PATHS = {
	raw: async () => {
		const engine = createZevmEngine()
		await engine.ready()
		let id = 0
		const request = async ({ method, params = [] }) => {
			if (method === 'bench_transfer') return engineTransfer(request, ...params)
			const response = JSON.parse(await engine.rpc(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })))
			if (response.error) throw new Error(`${method}: ${response.error.message}`)
			return response.result
		}
		return { request, close: () => engine.close() }
	},
	request: async () => {
		const engine = createZevmEngine()
		await engine.ready()
		const request = ({ method, params = [] }) =>
			method === 'bench_transfer' ? engineTransfer(request, ...params) : engine.request({ method, params })
		return { request, close: () => engine.close() }
	},
	viem: async () => {
		const client = createMemoryClient()
		await client.transport.tevm.ready()
		const request = ({ method, params = [] }) =>
			method === 'bench_transfer' ? engineTransfer(request, ...params) : client.request({ method, params })
		return { request, close: () => client.transport.tevm.close() }
	},
	local: async () => createLocalModel(),
}
const PATH_NAMES = Object.keys(PATHS)

/** Identical starting state on every path. */
const setup = async ({ request }) => {
	await request({ method: 'anvil_setBalance', params: [SENDER, q(10n ** 24n)] })
	await request({ method: 'anvil_setBalance', params: [RECIPIENT, q(0n)] })
	await request({ method: 'anvil_setCode', params: [CONTRACT, STORE] })
	await request({ method: 'anvil_setStorageAt', params: [CONTRACT, `0x${word(7n)}`, `0x${word(0xabcdefn)}`] })
}

/**
 * Workloads. Each runs `ops` operations and returns raw results (or a single canonical value).
 * Parity digesting (`keccak256(toHex(results.join(',')))`) runs AFTER stopping the benchmark clock
 * so JS hashing overhead never distorts engine `ns/op` measurements.
 * @type {Record<string, (path: {request: Function}, round: number, ops: number) => Promise<string | string[]>>}
 */
const WORKLOADS = {
	eth_getBalance: async ({ request }, _round, ops) => {
		let last
		for (let i = 0; i < ops; i++) last = await request({ method: 'eth_getBalance', params: [SENDER, 'latest'] })
		return last
	},
	eth_call_sload: async ({ request }, _round, ops) => {
		let last
		for (let i = 0; i < ops; i++)
			last = await request({ method: 'eth_call', params: [{ to: CONTRACT, data: `0x${word(7n)}` }, 'latest'] })
		return last
	},
	storage_write_read: async ({ request }, round, ops) => {
		const results = []
		for (let i = 0; i < ops; i++) {
			const slot = `0x${word(BigInt(1000 + (i % 8)))}`
			const value = `0x${word(BigInt(round) * 1_000_003n + BigInt(i))}`
			await request({ method: 'anvil_setStorageAt', params: [CONTRACT, slot, value] })
			results.push(await request({ method: 'eth_getStorageAt', params: [CONTRACT, slot, 'latest'] }))
		}
		return results
	},
	keccak256: async ({ request }, round, ops) => {
		const results = []
		for (let i = 0; i < ops; i++)
			results.push(await request({ method: 'web3_sha3', params: [`0x${word(BigInt(round) * 65_537n + BigInt(i))}`] }))
		return results
	},
	snapshot_revert: async ({ request }, round, ops) => {
		const results = []
		for (let i = 0; i < Math.max(1, Math.floor(ops / 4)); i++) {
			const id = await request({ method: 'evm_snapshot', params: [] })
			await request({ method: 'anvil_setBalance', params: [RECIPIENT, q(BigInt(round + i + 1))] })
			const during = await request({ method: 'eth_getBalance', params: [RECIPIENT, 'latest'] })
			const reverted = await request({ method: 'evm_revert', params: [id] })
			const after = await request({ method: 'eth_getBalance', params: [RECIPIENT, 'latest'] })
			results.push(`${during}:${reverted}:${after}`)
		}
		return results
	},
	transfer_and_mine: async ({ request }, round, ops) => {
		const results = []
		for (let i = 0; i < Math.max(1, Math.floor(ops / 10)); i++) {
			const receipt = await request({
				method: 'bench_transfer',
				params: [SENDER, RECIPIENT, q(BigInt(round * 31 + i + 1))],
			})
			const sender = await request({ method: 'eth_getBalance', params: [SENDER, 'latest'] })
			const recipient = await request({ method: 'eth_getBalance', params: [RECIPIENT, 'latest'] })
			results.push(`${receipt.status}:${receipt.gasUsed}:${sender}:${recipient}`)
		}
		return results
	},
}
const digestResult = (raw) => (Array.isArray(raw) ? keccak256(toHex(raw.join(','))) : raw)
const WORKLOAD_NAMES = Object.keys(WORKLOADS)
const opsOf = (workload, ops) =>
	workload === 'snapshot_revert'
		? Math.max(1, Math.floor(ops / 4))
		: workload === 'transfer_and_mine'
			? Math.max(1, Math.floor(ops / 10))
			: ops

/** @type {Record<string, number[]>} */
const samples = {}
const record = (mode, workload, path, nanosPerOp) => (samples[`${mode}|${workload}|${path}`] ??= []).push(nanosPerOp)
const parity = { checks: 0, mismatches: /** @type {string[]} */ ([]) }
const checkParity = (mode, workload, round, results) => {
	parity.checks++
	const reference = results[PATH_NAMES[0]]
	for (const path of PATH_NAMES)
		if (results[path] !== reference)
			parity.mismatches.push(
				`${mode} ${workload} round ${round}: ${path}=${results[path]} ${PATH_NAMES[0]}=${reference}`,
			)
}
const rotate = (items, by) => items.map((_, index) => items[(index + by) % items.length])

// Warm: one engine per path for the whole run.
const warm = {}
try {
	for (const name of PATH_NAMES) {
		warm[name] = await PATHS[name]()
		await setup(warm[name])
	}
	// One untimed pass, so JIT warm-up is not in the first sample. It is parity-checked too.
	for (const workload of WORKLOAD_NAMES) {
		const results = {}
		for (const path of PATH_NAMES) results[path] = digestResult(await WORKLOADS[workload](warm[path], 0, OPS))
		checkParity('warmup', workload, 0, results)
	}
	for (let round = 1; round <= ROUNDS; round++) {
		for (const workload of WORKLOAD_NAMES) {
			const results = {}
			for (const path of rotate(PATH_NAMES, round)) {
				const started = process.hrtime.bigint()
				const raw = await WORKLOADS[workload](warm[path], round, OPS)
				record('warm', workload, path, Number(process.hrtime.bigint() - started) / opsOf(workload, OPS))
				results[path] = digestResult(raw)
			}
			checkParity('warm', workload, round, results)
		}
	}
} finally {
	await Promise.allSettled(Object.values(warm).map((instance) => instance.close()))
}

// Cold: a new engine per sample. One operation batch of the smallest size, timed with construction and setup.
for (let round = 1; round <= COLD_ROUNDS; round++) {
	for (const workload of WORKLOAD_NAMES) {
		const results = {}
		for (const path of rotate(PATH_NAMES, round)) {
			let instance
			try {
				const started = process.hrtime.bigint()
				instance = await PATHS[path]()
				await setup(instance)
				const raw = await WORKLOADS[workload](instance, round, 10)
				record('cold', workload, path, Number(process.hrtime.bigint() - started))
				results[path] = digestResult(raw)
			} finally {
				if (instance) await instance.close().catch(() => {})
			}
		}
		checkParity('cold', workload, round, results)
	}
}

const rows = Object.entries(samples).map(([key, values]) => {
	const [mode, workload, path] = key.split('|')
	return { mode, workload, path, unit: mode === 'warm' ? 'ns/op' : 'ns/run', ...summarize(values) }
})
const report = {
	schema: 1,
	environment: {
		node: process.version,
		platform: platform(),
		arch: arch(),
		cpus: cpus().length,
		cpu: cpus()[0]?.model,
	},
	config: { rounds: ROUNDS, coldRounds: COLD_ROUNDS, ops: OPS },
	parity: { checks: parity.checks, mismatches: parity.mismatches.length, paths: PATH_NAMES, workloads: WORKLOAD_NAMES },
	results: rows,
}
if (jsonFile) writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`)

const micros = (nanos) => (nanos / 1000).toFixed(1).padStart(10)
console.log(
	`node ${process.version} ${platform()}/${arch()}, ${cpus().length} CPUs; rounds=${ROUNDS} cold-rounds=${COLD_ROUNDS} ops=${OPS}`,
)
console.log(
	`${'mode'.padEnd(5)} ${'workload'.padEnd(19)} ${'path'.padEnd(8)} ${'n'.padStart(4)} ${'median µs'.padStart(10)} ${'p95 µs'.padStart(10)} ${'p99 µs'.padStart(10)} ${'IQR µs'.padStart(10)}`,
)
for (const row of rows)
	console.log(
		`${row.mode.padEnd(5)} ${row.workload.padEnd(19)} ${row.path.padEnd(8)} ${String(row.n).padStart(4)} ${micros(row.median)} ${micros(row.p95)} ${micros(row.p99)} ${micros(row.iqr)}`,
	)
console.log(`parity: ${parity.checks} checks across ${PATH_NAMES.length} paths, ${parity.mismatches.length} mismatches`)
if (parity.mismatches.length > 0) {
	for (const mismatch of parity.mismatches.slice(0, 20)) console.error(`PARITY MISMATCH ${mismatch}`)
	process.exit(1)
}
