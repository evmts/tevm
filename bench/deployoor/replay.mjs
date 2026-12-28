import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { summarize } from '../stats.mjs'

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// The pinned EDR helper signs in viem. Stop at its actual provider boundary for playback.
const loadEdr = async (source, dir) => {
	const filename = join(dir, 'test', 'edr-replay.ts')
	const head = source.slice(0, source.indexOf('export const makeEvmClients'))
	const bridge = source.slice(
		source.indexOf('  const context = await contextReady;'),
		source.indexOf('  const account = accounts[0]'),
	)
	writeFileSync(filename, `${head}export const createEdr = async () => {\n${bridge}return {request};\n};\n`, {
		flag: 'wx',
	})
	try {
		return (await import(pathToFileURL(filename).href)).createEdr
	} finally {
		unlinkSync(filename)
	}
}

// Block timestamps and block hashes differ. Fee suggestions are policy, not execution results.
// Check contract creation, return data, transaction hashes, gas, status, logs and nonce reads.
const comparable = (method, value) => {
	if (method === 'eth_getBlockByNumber') return [value.number, value.gasLimit]
	if (method === 'eth_maxPriorityFeePerGas') {
		assert.match(value, /^0x[0-9a-f]+$/i)
		return null
	}
	if (method === 'eth_getTransactionReceipt')
		return [
			value.status,
			value.transactionHash,
			value.contractAddress,
			value.blockNumber,
			value.gasUsed,
			value.logs.map(({ address, topics, data }) => [address, topics, data]),
		]
	return value
}

// Only the two expected provider errors are equivalent. EDR's helper throws
// plain Error objects. The native engine preserves the RPC code and revert bytes.
function checkError(provider, method, error) {
	if (method === 'eth_fillTransaction') {
		if (provider === 'edr') assert.match(error.message, /Method eth_fillTransaction is not supported/)
		else assert.equal(error.code, -32601)
		return
	}
	if (method !== 'eth_estimateGas') throw error
	if (provider === 'edr') assert.match(error.message, /reverted with reason string 'boom'/)
	else {
		assert.equal(error.code, 3)
		const offset = '20'.padStart(64, '0')
		const length = '4'.padStart(64, '0')
		const reason = Buffer.from('boom').toString('hex').padEnd(64, '0')
		assert.equal(error.data, `0x08c379a0${offset}${length}${reason}`)
	}
}

async function play(chains, create, provider) {
	const results = []
	const failures = {}
	const start = performance.now()
	for (const chain of chains) {
		const engine = await create()
		try {
			for (const request of chain) {
				let value
				try {
					value = await engine.request(request)
				} catch (error) {
					checkError(provider, request.method, error)
					failures[request.method] = (failures[request.method] ?? 0) + 1
					value = 'error'
				}
				results.push([request.method, value])
			}
		} finally {
			await engine.close?.()
		}
	}
	const elapsed = performance.now() - start
	assert.equal(failures.eth_fillTransaction, 50)
	assert.equal(failures.eth_estimateGas, 1)
	assert.equal(results.filter(([key]) => key === 'eth_sendRawTransaction').length, 49)
	assert.equal(results.filter(([key]) => key === 'eth_getTransactionReceipt').length, 43)
	const digest = hash(results.map(([method, value]) => [method, comparable(method, value)]))
	return { elapsed, digest }
}

/** Replay the same signed requests from the EDR profile on fresh, isolated chains in one process. */
export async function replay({ source, dir, out, createProvider, rounds }) {
	const chains = readdirSync(out)
		.filter((name) => name.endsWith('.chain'))
		.map((name) => {
			const lines = readFileSync(join(out, name), 'utf8').trim()
			return lines ? lines.split('\n').map(JSON.parse) : []
		})
		.sort((a, b) => hash(a).localeCompare(hash(b)))
	assert.equal(chains.length, 27)
	assert.equal(chains.flat().length, 384)
	const providers = {
		edr: await loadEdr(source, dir),
		async: () => createProvider({ chainId: 31337, nativeDispatch: 'async' }),
		sync: () => createProvider({ chainId: 31337, nativeDispatch: 'sync' }),
	}
	const keys = Object.keys(providers)
	const samples = { edr: [], async: [], sync: [] }
	let reference
	for (let i = -4; i < rounds; i++) {
		const offset = (i + 4) % 3
		const order = [...keys.slice(offset), ...keys.slice(0, offset)]
		if (i % 2) order.reverse()
		for (const key of order) {
			const { elapsed, digest } = await play(chains, providers[key], key)
			reference ??= digest
			assert.equal(digest, reference, `${key} replay changed an execution result`)
			if (i >= 0) samples[key].push(+elapsed.toFixed(3))
		}
	}
	for (const key of keys)
		console.log(
			'replay',
			JSON.stringify({
				key,
				requests: 384,
				chains: 27,
				trace: hash(chains),
				digest: reference,
				ms: summarize(samples[key]),
				samples: samples[key],
			}),
		)
}
