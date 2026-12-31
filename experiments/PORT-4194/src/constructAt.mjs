import { size, toHex } from 'viem'
import { SystemError } from './SystemError.mjs'

const GAS = '0x1c9c380'
const CODE_READS = new Set(['EXTCODESIZE', 'EXTCODEHASH', 'EXTCODECOPY'])
const CALLS = new Set(['CALL', 'STATICCALL', 'DELEGATECALL', 'CALLCODE'])
/** Block and fee values differ between the machine that builds an image and the chain that loads it. */
const ENVIRONMENT = new Set([
	'TIMESTAMP', 'NUMBER', 'BLOCKHASH', 'PREVRANDAO', 'DIFFICULTY', 'COINBASE', 'BASEFEE', 'BLOBBASEFEE', 'GASLIMIT', 'GASPRICE',
])

/** @param {unknown} word A structLog stack word, with or without 0x. */
const toAddress = (word) => `0x${String(word).replace(/^0x/, '').padStart(64, '0').slice(24).toLowerCase()}`

/** Summarize what a constructor observed, at every call depth. */
export const auditTrace = (structLogs) => {
	const touched = new Set()
	const environment = new Set()
	let chainId = false
	let selfdestruct = false
	for (const { op, stack } of structLogs) {
		if (CODE_READS.has(op)) touched.add(toAddress(stack.at(-1)))
		else if (CALLS.has(op)) touched.add(toAddress(stack.at(-2)))
		else if (ENVIRONMENT.has(op)) environment.add(op)
		else if (op === 'CHAINID') chainId = true
		else if (op === 'SELFDESTRUCT') selfdestruct = true
	}
	return { touched, environment: [...environment], chainId, selfdestruct }
}

/** Turn a prestateTracer diff into account patches. Zero marks a cleared slot. The sender is left alone. */
const patchesFrom = ({ pre = {}, post = {} }, sender) => {
	const patches = {}
	for (const address of new Set([...Object.keys(pre), ...Object.keys(post)])) {
		if (address.toLowerCase() === sender) continue
		const patch = {}
		const after = post[address] ?? {}
		if (after.balance !== undefined) patch.balance = toHex(BigInt(after.balance))
		if (after.nonce !== undefined) patch.nonce = toHex(BigInt(after.nonce))
		if (after.code !== undefined) patch.code = after.code
		const storage = {}
		for (const slot of Object.keys(pre[address]?.storage ?? {})) storage[slot] = `0x${'0'.repeat(64)}`
		Object.assign(storage, after.storage)
		if (Object.keys(storage).length > 0) patch.storage = storage
		if (Object.keys(patch).length > 0) patches[address.toLowerCase()] = patch
	}
	return patches
}

/**
 * Run creation code *at* a fixed address and return the resulting account patches without keeping any
 * change on the node. The creation code is placed at the address and called, so `address(this)`,
 * immutables, constructor storage and child contracts all come from the real EVM. No block is mined.
 *
 * CREATE runs with no code at the address yet. A constructor that could notice the difference is
 * refused (`SELF_OBSERVED`) when `audit` is on.
 * @param {(request: {method: string, params?: unknown[]}) => Promise<any>} request
 * @param {{address: string, initcode: string, from: string, value?: bigint, audit?: boolean}} options
 */
export const constructAt = async (request, { address, initcode, from, value = 0n, audit = true }) => {
	const target = address.toLowerCase()
	const rpc = (method, ...params) => request({ method, params })
	if (size(initcode) > 49_152) throw new SystemError('INITCODE_TOO_LARGE', `Creation code for ${address} exceeds EIP-3860`)
	if ((await rpc('eth_getCode', address, 'latest')) !== '0x' || BigInt(await rpc('eth_getTransactionCount', address, 'latest')) !== 0n)
		throw new SystemError('COLLISION', `${address} already holds a contract`)
	const snapshot = await rpc('evm_snapshot')
	try {
		await rpc('anvil_setCode', address, initcode)
		await rpc('anvil_setNonce', address, '0x1') // EIP-161: a contract starts at nonce 1, which fixes child addresses
		const call = { from, to: address, gas: GAS, value: toHex(value) }
		let runtime
		let report
		if (audit) {
			const trace = await rpc('debug_traceCall', call, 'latest', { disableStorage: true }).catch((cause) => {
				if (!/memory budget/.test(cause?.message)) throw cause
				throw new SystemError('AUDIT_LIMIT', `The constructor at ${address} runs too many steps for the node to trace`, { cause })
			})
			if (!trace.failed) runtime = trace.returnValue
			report = auditTrace(trace.structLogs)
		} else {
			const trace = await rpc('debug_traceCall', call, 'latest', { tracer: 'callTracer' })
			if (trace.error === undefined) runtime = trace.output ?? '0x'
		}
		if (runtime === undefined) return { reverted: await revertOf(rpc, call), report }
		runtime = runtime.startsWith('0x') ? runtime : `0x${runtime}`
		if (size(runtime) > 24_576) throw new SystemError('CODE_TOO_LARGE', `Runtime code for ${address} exceeds EIP-170`)
		if (/^0xef/i.test(runtime)) throw new SystemError('RESERVED_CODE', `Runtime code for ${address} starts with 0xEF (EIP-3541)`)
		const diff = await rpc('debug_traceCall', call, 'latest', { tracer: 'prestateTracer', tracerConfig: { diffMode: true } })
		const patches = patchesFrom(diff, from.toLowerCase())
		patches[target] = { nonce: '0x1', ...patches[target], code: runtime }
		return { patches, report }
	} finally {
		await rpc('evm_revert', snapshot)
	}
}

const revertOf = async (rpc, call) => {
	try {
		await rpc('eth_call', call, 'latest')
	} catch (error) {
		return { data: typeof error?.data === 'string' ? error.data : error?.data?.data, cause: error }
	}
	return { data: undefined }
}
