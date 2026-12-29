import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { summarize } from '../stats.mjs'
import { checkAnswers } from './answers.mjs'

const expectedTrace = 'e9e866f03e4911bd1cba0cc2cd5060ab5e78fbd8c5c57373fd836801e837fd26'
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
	const digest = checkAnswers(results, provider)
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
	const trace = hash(chains)
	assert.equal(trace, expectedTrace, 'Deployoor request trace changed')
	const providers = {
		edr: await loadEdr(source, dir),
		async: () => createProvider({ chainId: 31337, nativeDispatch: 'async' }),
		sync: () => createProvider({ chainId: 31337, nativeDispatch: 'sync' }),
	}
	const keys = Object.keys(providers)
	const samples = { edr: [], async: [], sync: [] }
	const digests = {}
	for (let i = -4; i < rounds; i++) {
		const offset = (i + 4) % 3
		const order = [...keys.slice(offset), ...keys.slice(0, offset)]
		if (i % 2) order.reverse()
		for (const key of order) {
			const { elapsed, digest } = await play(chains, providers[key], key)
			digests[key] = digest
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
				trace,
				digest: digests[key],
				ms: summarize(samples[key]),
				samples: samples[key],
			}),
		)
}
