import { transform } from 'sucrase'
import * as tevm from 'tevm'
import * as actions from 'tevm/actions'
import * as common from 'tevm/common'
import * as contract from 'tevm/contract'
import * as memoryClient from 'tevm/memory-client'
import * as node from 'tevm/node'
import * as utils from 'tevm/utils'
import * as viem from 'viem'
import { createAssert, show } from './assert.js'
import { beginSession } from './engine-host.js'

const MODULES = {
	tevm,
	'tevm/actions': actions,
	'tevm/common': common,
	'tevm/contract': contract,
	'tevm/memory-client': memoryClient,
	'tevm/node': node,
	'tevm/utils': utils,
	viem,
	'viem/chains': common,
}
const FILE = 'sample.ts'
// `new AsyncFunction` puts two lines ahead of the body.
const HEADER_LINES = 2
const AsyncFunction = (async () => {}).constructor

/** Line of the innermost frame inside the sample, or undefined. */
const sampleLine = (stack = '') => {
	const line = Number(stack.match(new RegExp(`${FILE.replace('.', '\\.')}:(\\d+)`))?.[1])
	return line > HEADER_LINES ? line - HEADER_LINES : undefined
}

const describeError = (error) => ({
	name: error?.name ?? 'Error',
	// viem appends its version and request dump after the first paragraph.
	message: String(error?.shortMessage ?? error?.message ?? error),
	line: sampleLine(error?.stack) ?? error?.loc?.line,
})

/**
 * Run one TypeScript sample to completion against an isolated engine.
 * @param {string} code
 * @param {{ module: WebAssembly.Module, fetch?: typeof fetch, traceAt?: number, onTrace?: (trace: any, request: any) => void }} options
 */
export const execute = async (code, { module, fetch, traceAt = -1, onTrace }) => {
	const checks = []
	const logs = []
	const rpc = []
	beginSession({ module, fetch, traceAt, onTrace, onRpc: (entry) => rpc.push(entry) })
	const assert = createAssert((check) => checks.push({ ...check, line: sampleLine(new Error().stack) }))
	const log = (level) => (...values) =>
		logs.push({ level, text: values.map((value) => (typeof value === 'string' ? value : show(value))).join(' ') })
	const require = (name) => {
		if (/^(node:)?assert(\/strict)?$/.test(name)) return { __esModule: true, default: assert, ...assert }
		if (Object.hasOwn(MODULES, name)) return { __esModule: true, ...MODULES[name] }
		throw new Error(`'${name}' is not available in the page. Use ${Object.keys(MODULES).join(', ')} or node:assert/strict.`)
	}
	const started = performance.now()
	let error
	try {
		const js = transform(code, { transforms: ['typescript', 'imports'], filePath: FILE, production: true }).code
		const run = new AsyncFunction('require', 'exports', 'console', 'process', `${js}\n//# sourceURL=${FILE}`)
		await run(require, {}, { log: log('log'), info: log('log'), warn: log('warn'), error: log('error') }, { env: {} })
	} catch (cause) {
		error = describeError(cause)
	}
	return { ok: error === undefined, error, checks, logs, rpc, ms: performance.now() - started }
}
