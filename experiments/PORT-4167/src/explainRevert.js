import { decodeErrorResult, toFunctionSelector } from 'viem'
import { createLabeler } from './label.js'
import { shadow, val } from './shadow.js'
import { leafKey, proposeFlip } from './solve.js'

/**
 * @typedef {{request: (args: {method: any, params?: any}) => Promise<any>}} RpcClient
 * @typedef {{to: `0x${string}`, from?: `0x${string}`, data?: `0x${string}`, value?: `0x${string}`, gas?: `0x${string}`}} RpcCall
 * @typedef {{leaf: import('./shadow.js').Leaf, value: bigint, before: bigint}} Edit
 * @typedef {{input: string, kind: string, now: string, passes: string, fails: string, relation: 'at least' | 'at most' | 'exactly' | 'changed to', clock: boolean, edit: Edit, failing: Edit}} Remedy
 * @typedef {{where: string, address: string, pc: number, path: string[], condition: string}} Cause
 * @typedef {{status: 'explained' | 'partial' | 'unexplained' | 'unavailable', reason: string, data: string, causes: Cause[], remedies: Remedy[][], note?: string, stats: {replays: number, traces: number, steps: number, ms: number}}} Explanation
 * `remedies` lists alternatives; an alternative with several entries needs all of them.
 * @typedef {{contracts?: import('./label.js').Contracts, allowSnapshot?: boolean, maxReplays?: number, maxGuards?: number, blockTag?: string}} ExplainOptions
 */

const ANY_SENDER = '0x0000000000000000000000000000000000000000'
const hex = (n) => `0x${n.toString(16)}`
const word = (n) => `0x${n.toString(16).padStart(64, '0')}`

/** First well-formed revert payload and message in a (possibly viem-wrapped) error chain. */
function readFailure(error) {
	let data = '0x'
	let message = ''
	let code
	for (let e = error, i = 0; e && typeof e === 'object' && i < 12; e = e.cause, i++) {
		if (data === '0x' && typeof e.data === 'string' && /^0x([0-9a-f]{2})*$/i.test(e.data)) data = e.data
		if (typeof e.code === 'number' && e.code !== -1) code ??= e.code
		message ||= e.details || e.shortMessage || e.message || ''
	}
	return { data, message: message.split('\n')[0], code }
}

/** @param {string} data @param {readonly any[]} abi @param {string} fallback */
export function decodeReason(data, abi, fallback) {
	if (data.length < 10) return fallback
	try {
		const { errorName, args = [] } = decodeErrorResult({
			abi: /** @type {any} */ (abi),
			data: /** @type {any} */ (data),
		})
		if (errorName === 'Error') return String(args[0]) || `${fallback} (empty reason)`
		return `${errorName}(${args.map((arg) => (typeof arg === 'object' ? JSON.stringify(arg, (_, v) => (typeof v === 'bigint' ? String(v) : v)) : String(arg))).join(', ')})`
	} catch {
		return `${fallback} (${data.slice(0, 10)})`
	}
}

/** Lowercases keys and indexes functions by selector. */
export function indexContracts(contracts = {}) {
	/** @type {import('./label.js').Contracts} */
	const out = {}
	for (const [address, info] of Object.entries(contracts)) {
		const selectors = {}
		for (const item of info.abi ?? []) if (item.type === 'function') selectors[toFunctionSelector(item)] = item
		out[address.toLowerCase()] = { ...info, selectors }
	}
	return out
}

/**
 * Explains why a call fails by finding the smallest input or state change that makes it succeed.
 *
 * Every remedy returned was replayed on the engine: the call succeeded at `passes` and failed at `fails`,
 * and those two values are adjacent. Returns undefined when the call does not fail.
 *
 * Replays use `eth_call` overrides and leave the chain untouched. `allowSnapshot` additionally lets the search
 * retrace a modified state inside `evm_snapshot`/`evm_revert`, which is needed when several independent
 * conditions fail. Enable it only when nothing else is writing to the node.
 *
 * @param {RpcClient} client
 * @param {RpcCall} call
 * @param {ExplainOptions} [options]
 * @returns {Promise<Explanation | undefined>}
 */
export async function explainRevert(client, call, options = {}) {
	const { allowSnapshot = false, maxReplays = 600, maxGuards = 40, blockTag = 'latest' } = options
	const started = performance.now()
	const contracts = indexContracts(options.contracts)
	const abi = Object.values(contracts).flatMap((c) => c.abi ?? [])
	const stats = { replays: 0, traces: 0, steps: 0, ms: 0 }
	const label = createLabeler(contracts, call)
	const done = (result) => ({
		data: failure.data,
		causes: [],
		remedies: [],
		...result,
		stats: { ...stats, ms: performance.now() - started },
	})

	const failure = await client
		.request({ method: 'eth_call', params: [call, blockTag] })
		.then(() => undefined, readFailure)
	if (!failure) return undefined
	const reason = decodeReason(failure.data, abi, failure.message || 'execution reverted')

	/** Turns edits into a call object plus state and block overrides. */
	const materialize = async (edits) => {
		const tx = { ...call }
		const state = {}
		const block = {}
		for (const { leaf, value, before } of edits) {
			const account = leaf.address && (state[leaf.address] ??= {})
			if (leaf.kind === 'calldata') {
				const at = 2 + leaf.offset * 2
				const data = tx.data ?? '0x'
				tx.data = /** @type {any} */ (data.slice(0, at) + word(value).slice(2) + data.slice(at + 64))
			} else if (leaf.kind === 'storage') (account.stateDiff ??= {})[leaf.slot] = word(value)
			else if (leaf.kind === 'balance') {
				const start = BigInt(await client.request({ method: 'eth_getBalance', params: [leaf.address, blockTag] }))
				const moved = start + value - before
				if (moved < 0n) return undefined
				account.balance = hex(moved)
			} else if (leaf.kind === 'caller') tx.from = `0x${word(value).slice(-40)}`
			else if (leaf.kind === 'value') tx.value = hex(value)
			else if (leaf.kind === 'gas') tx.gas = hex(value)
			else if (leaf.kind === 'timestamp') block.time = hex(value)
			else if (leaf.kind === 'number') block.number = hex(value)
		}
		for (const address of Object.keys(state)) if (Object.keys(state[address]).length === 0) delete state[address]
		return { tx, state, block }
	}

	/** @param {Edit[]} edits @returns {Promise<{ok: boolean, data: string, message: string}>} */
	const replay = async (edits) => {
		if (edits.some((e) => e.leaf.kind === 'caller' && (e.value >> 160n || e.value === 0n)))
			return { ok: false, data: '0x', message: 'invalid sender' }
		if (++stats.replays > maxReplays) throw new BudgetError()
		const made = await materialize(edits)
		if (!made) return { ok: false, data: '0x', message: 'impossible balance' }
		const { tx, state, block } = made
		try {
			if (Object.keys(block).length) {
				const input = { blockStateCalls: [{ blockOverrides: block, stateOverrides: state, calls: [tx] }] }
				const [result] = await client.request({ method: 'eth_simulateV1', params: [input, blockTag] })
				const outcome = result.calls[0]
				return {
					ok: outcome.status === '0x1',
					data: outcome.error?.data ?? outcome.returnData,
					message: outcome.error?.message ?? '',
				}
			}
			await client.request({
				method: 'eth_call',
				params: [tx, blockTag, ...(Object.keys(state).length ? [state] : [])],
			})
			return { ok: true, data: '0x', message: '' }
		} catch (error) {
			return { ok: false, ...readFailure(error) }
		}
	}

	const trace = async (edits) => {
		stats.traces++
		const run = async (tx) => {
			const result = await client.request({
				method: 'debug_traceCall',
				params: [tx, blockTag, { disableStorage: true }],
			})
			if (result.truncated) throw new Error('trace truncated')
			stats.steps += result.structLogs.length
			return { length: result.structLogs.length, ...shadow(result.structLogs, { from: ANY_SENDER, ...tx }) }
		}
		if (edits.length === 0) return run(call)
		const made = await materialize(edits)
		if (!made) throw new Error('impossible balance')
		if (Object.keys(made.state).length + Object.keys(made.block).length === 0) return run(made.tx)
		if (!allowSnapshot) return undefined
		const id = await client.request({ method: 'evm_snapshot', params: [] })
		try {
			for (const [address, account] of Object.entries(made.state)) {
				if (account.balance) await client.request({ method: 'anvil_setBalance', params: [address, account.balance] })
				for (const [slot, value] of Object.entries(account.stateDiff ?? {}))
					await client.request({ method: 'anvil_setStorageAt', params: [address, slot, value] })
			}
			if (made.block.number) return undefined
			if (made.block.time) {
				await client.request({ method: 'evm_setNextBlockTimestamp', params: [made.block.time] })
				await client.request({ method: 'evm_mine', params: [] })
			}
			return await run(made.tx)
		} finally {
			if ((await client.request({ method: 'evm_revert', params: [id] })) !== true)
				// biome-ignore lint/correctness/noUnsafeFinally: a lost chain state outranks whatever the retrace returned.
				throw new RestoreError('evm_revert did not restore the snapshot taken to explain a revert')
		}
	}

	/** Moves a passing value next to the closest failing one, then tests one step past it. */
	const tighten = async (edits, proposal) => {
		const { leaf, view } = proposal
		const others = without(edits, leaf)
		const base = val(proposal.node)
		const before = originOf(edits, proposal)
		const mask = ((1n << view.bits) - 1n) << view.shift
		const full = (f) => (base & ~mask & ((1n << 256n) - 1n)) | ((f << view.shift) & mask)
		const test = async (f) => (await replay([...others, { leaf, value: full(f), before }])).ok
		let fails = label.field(base, view)
		let passes = label.field(proposal.value, view)
		const up = passes > fails
		const step = up ? 1n : -1n
		if (passes - step !== fails && !(await test(passes - step))) fails = passes - step
		while (passes - step !== fails) {
			const middle = (passes + fails) / 2n
			if (await test(middle)) passes = middle
			else fails = middle
		}
		const beyond = passes + step
		const limit = beyond < 0n || beyond >= 1n << view.bits
		const open = limit || (await test(beyond))
		const { name, type } = label.input(leaf, view)
		const flag = type === 'bool' || type === 'address' || leaf.kind === 'caller'
		return {
			input: name,
			kind: leaf.kind,
			now: label.show(type, label.field(before, view)),
			passes: label.show(type, passes),
			fails: label.show(type, fails),
			relation: flag ? 'changed to' : !open ? 'exactly' : up ? 'at least' : 'at most',
			clock: false,
			edit: { leaf, value: full(passes), before },
			failing: { leaf, value: full(fails), before },
		}
	}

	const causeOf = (guard) => {
		const path = []
		for (let f = guard.frame; f; f = f.parent) path.unshift(label.frameName(f))
		return {
			where: label.contractName(guard.frame.code),
			address: guard.frame.code,
			pc: guard.pc,
			path,
			condition: label.condition(guard.cond, guard.truth),
		}
	}

	const fund = async (guard) => {
		// A transfer the sender could not fund has no BALANCE step to read the amount from.
		const held = guard.cond.args[0]
		if (held?.leaf?.kind !== 'balance' || held.v !== undefined) return
		const start = BigInt(await client.request({ method: 'eth_getBalance', params: [held.leaf.address, blockTag] }))
		held.v = word(start + (held.leaf.address === call.to.toLowerCase() ? BigInt(call.value ?? 0) : 0n)).slice(2)
	}

	/** `a || b` compiles to consecutive branches: earlier checks in the same frame may offer other ways to pass. */
	const alternatives = async (edits, run, guard, known) => {
		const found = []
		const earlier = run.guards
			.filter((g) => g.frame === guard.frame && g.step < guard.step)
			.slice(-12)
			.reverse()
		for (const g of earlier)
			for (const proposal of proposeFlip(g.cond, !g.truth)) {
				if ([...known, ...found].some((r) => leafKey(r.edit.leaf) === leafKey(proposal.leaf))) continue
				const edit = { leaf: proposal.leaf, value: proposal.value, before: originOf(edits, proposal) }
				if ((await replay([...without(edits, edit.leaf), edit])).ok) found.push(await tighten(edits, proposal))
			}
		return found
	}

	let best
	/** Searches guards from the failure backwards; recurses once a change exposes a later failure. */
	const search = async (edits, causes, depth, run, current) => {
		const partial = []
		let visited = 0
		for (const guard of [...run.guards].reverse()) {
			await fund(guard)
			const proposals = proposeFlip(guard.cond, !guard.truth)
			if (proposals.length === 0) continue
			if (++visited > maxGuards) break
			const remedies = []
			for (const proposal of proposals) {
				if (remedies.some((r) => leafKey(r.edit.leaf) === leafKey(proposal.leaf))) continue
				const edit = { leaf: proposal.leaf, value: proposal.value, before: originOf(edits, proposal) }
				const outcome = await replay([...without(edits, edit.leaf), edit])
				if (outcome.ok) remedies.push(await tighten(edits, proposal))
				else if (outcome.data !== current.data || outcome.message !== current.message)
					partial.push({ guard, proposal, edit, outcome })
				else if (allowSnapshot) partial.push({ guard, proposal, edit, outcome })
			}
			if (remedies.length === 0) continue
			const clock = mentions(guard.cond, 'timestamp')
			for (const remedy of remedies) remedy.clock = clock && remedy.kind !== 'timestamp'
			return {
				causes: [...causes, causeOf(guard)],
				remedies: [...remedies, ...(await alternatives(edits, run, guard, remedies))],
			}
		}
		if (depth >= 3) return undefined
		// Prefer changing what the caller sends over changing contract state.
		const sent = (step) => (['calldata', 'value', 'caller'].includes(step.edit.leaf.kind) ? 0 : 1)
		partial.sort((x, y) => sent(x) - sent(y))
		for (const step of partial.slice(0, 20)) {
			const next = [...without(edits, step.edit.leaf), step.edit]
			const rerun = await trace(next).catch((error) => {
				if (error instanceof RestoreError) throw error
			})
			if (!rerun) {
				// No retrace: only a different, non-empty reason shows that the call got further.
				if (step.outcome.data.length >= 10 && step.outcome.data !== current.data)
					best ??= { cause: causeOf(step.guard), step }
				continue
			}
			const { step: at, pc, truth } = step.guard
			const flipped = rerun.guards.some((g) => g.step === at && g.pc === pc && g.truth !== truth)
			if (!flipped) continue
			// Flipping a check that had passed fails sooner; only a longer run shows progress.
			if (rerun.length <= run.length) continue
			best ??= { cause: causeOf(step.guard), step }
			const found = await search(next, [...causes, causeOf(step.guard)], depth + 1, rerun, step.outcome)
			if (found) return { ...found, chain: [step, ...(found.chain ?? [])] }
		}
		return undefined
	}

	let run
	try {
		run = await trace([])
	} catch (error) {
		return done({ status: 'unavailable', reason, note: `no usable trace: ${readFailure(error).message || error}` })
	}
	try {
		if (run.halt === 'out of gas' && call.gas) {
			const leaf = { kind: 'gas' }
			const limit = 30_000_000n
			const node = { op: 'GAS', args: [], n: BigInt(call.gas) }
			if (limit > node.n && (await replay([{ leaf, value: limit, before: node.n }])).ok) {
				const remedy = await tighten([], { leaf, node, value: limit, view: { shift: 0n, bits: 256n } })
				const cause = {
					where: label.contractName(call.to),
					address: call.to.toLowerCase(),
					pc: -1,
					path: [],
					condition: `gas limit (${node.n}) ran out`,
				}
				return done({ status: 'explained', reason: 'out of gas', causes: [cause], remedies: [[remedy]] })
			}
		}
		const found = await search([], [], 0, run, failure)
		if (found) {
			const { causes, remedies, chain = [] } = found
			if (chain.length === 0) return done({ status: 'explained', reason, causes, remedies: remedies.map((r) => [r]) })
			// Several conditions fail. Keep only the changes each alternative needs, and tighten those that remain.
			const sets = []
			for (const last of remedies) {
				let set = [...chain.map((s) => ({ ...s })), { edit: last.edit, remedy: last }]
				set = set.filter(
					(item, i) => !set.slice(i + 1).some((later) => leafKey(later.edit.leaf) === leafKey(item.edit.leaf)),
				)
				for (const item of [...set]) {
					const rest = set.filter((other) => other !== item).map((other) => other.edit)
					if (set.length > 1 && (await replay(rest)).ok) set = set.filter((other) => other !== item)
					else if (item.proposal) {
						item.remedy = await tighten(rest, item.proposal)
						item.edit = item.remedy.edit
					}
				}
				sets.push(set.map((item) => item.remedy))
			}
			return done({ status: 'explained', reason, causes, remedies: sets.sort((x, y) => x.length - y.length) })
		}
	} catch (error) {
		if (!(error instanceof BudgetError)) throw error
		return done({ status: 'unexplained', reason, note: `search stopped after ${maxReplays} replays` })
	}
	for (const { to, entered } of [...run.calls].reverse()) {
		if (entered || BigInt(to) < 0x400n) continue
		if ((await client.request({ method: 'eth_getCode', params: [to, blockTag] })) !== '0x') continue
		return done({ status: 'partial', reason, note: `${label.contractName(to)} was called but has no contract code` })
	}
	if (best) {
		const { name, type } = label.input(best.step.proposal.leaf, best.step.proposal.view)
		const then = decodeReason(best.step.outcome.data, abi, best.step.outcome.message)
		const value = label.show(type, label.field(best.step.proposal.value, best.step.proposal.view))
		return done({
			status: 'partial',
			reason,
			causes: [best.cause],
			note: `changing ${name} to ${value} is not enough: the call then fails with ${then}`,
		})
	}
	return done({
		status: 'unexplained',
		reason,
		note: 'no single input or state value was found that makes this call succeed',
	})
}

class BudgetError extends Error {}
/** The node could not be put back. Never swallowed: the caller's chain is no longer in its original state. */
class RestoreError extends Error {}

const without = (edits, leaf) => edits.filter((e) => leafKey(e.leaf) !== leafKey(leaf))
const mentions = (node, kind, depth = 0) =>
	node.leaf?.kind === kind || (depth < 32 && node.args.some((n) => mentions(n, kind, depth + 1)))
/** Value an input had in the original call, even when the search already changed it. */
const originOf = (edits, { leaf, node }) => edits.find((e) => leafKey(e.leaf) === leafKey(leaf))?.before ?? val(node)

/** Renders an explanation for a terminal or an error message. @param {Explanation} e */
export function formatExplanation(e) {
	const lines = [`Reverted: ${e.reason}`]
	e.causes.forEach((cause) => {
		lines.push(
			`  at ${cause.path.join(' > ') || cause.where}${cause.pc >= 0 ? ` (${cause.address} pc ${cause.pc})` : ''}`,
		)
		lines.push(`  because ${cause.condition}`)
	})
	if (e.remedies.length) lines.push('  The call succeeds with any one of these (each replayed):')
	const describe = (r) => {
		const bound = r.relation.startsWith('at ') && r.fails !== r.now ? `; ${r.fails} still fails` : ''
		const clock = r.clock ? ', moves with block time' : ''
		return `${r.input} ${r.relation} ${r.passes} (now ${r.now}${bound}${clock})`
	}
	for (const all of e.remedies) lines.push(`    - ${all.map(describe).join('\n      AND ')}`)
	if (e.note) lines.push(`  Note: ${e.note}`)
	return lines.join('\n')
}
