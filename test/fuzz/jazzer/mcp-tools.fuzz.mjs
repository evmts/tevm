import { FuzzedDataProvider } from '@jazzer.js/core'
import { createSessionManager, executeTool, toJsonValue } from '@tevm/mcp'

const sessions = createSessionManager()
const REAL_SESSION_TOOLS = [
	'evm_get_account',
	'evm_call',
	'evm_simulate_bundle',
	'evm_trace_call',
	'evm_set_account',
	'evm_deal_erc20',
	'evm_mine',
	'evm_snapshot',
	'evm_revert',
]

let sessionHandlePromise = null
const ensureSessionHandle = () => {
	if (!sessionHandlePromise) {
		sessionHandlePromise = executeTool('evm_create_session', {}, sessions).then((res) => {
			const handle = res?.handle
			if (typeof handle !== 'string' || handle.length === 0) {
				throw new Error(`Failed to bootstrap MCP fuzz session: ${JSON.stringify(res)}`)
			}
			return handle
		})
	}
	return sessionHandlePromise
}

/**
 * Coverage-guided LibFuzzer target for @tevm/mcp:
 * - toJsonValue must always emit strictly JSON-serializable output
 * - executeTool must cleanly handle both real session-bound tools and arbitrary untrusted names/inputs
 * @param {Buffer} data
 */
export async function fuzz(data) {
	const provider = new FuzzedDataProvider(data)
	const mode = provider.consumeIntegralInRange(0, 2)

	if (mode === 0) {
		const big = provider.consumeBigIntegral(16, true)
		const bytes = Uint8Array.from(provider.consumeBytes(32))
		const label = provider.consumeRemainingAsString()
		const payload = {
			big,
			bytes,
			nested: new Map([
				[label, new Set([big, label])],
				['err', new Error(label)],
			]),
		}
		const converted = toJsonValue(payload)
		const json = JSON.stringify(converted)
		if (typeof json !== 'string') {
			throw new Error('toJsonValue output was not JSON serializable')
		}
		return
	}

	if (mode === 1) {
		// Exercise real session-backed MCP tools inside a snapshot/revert boundary.
		const session = await ensureSessionHandle()
		const toolName = REAL_SESSION_TOOLS[provider.consumeIntegralInRange(0, REAL_SESSION_TOOLS.length - 1)]
		const raw = provider.consumeRemainingAsString()
		/** @type {Record<string, unknown>} */
		let args = { session }
		try {
			const parsed = JSON.parse(raw)
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				args = { ...parsed, session }
			}
		} catch {
			args = { session, raw }
		}
		const snap = await executeTool('evm_snapshot', { session }, sessions).catch(() => null)
		try {
			await executeTool(toolName, args, sessions)
		} catch (error) {
			if (!(error instanceof Error)) {
				throw new Error(`executeTool threw non-Error: ${String(error)}`)
			}
		} finally {
			if (snap?.snapshotId) {
				await executeTool('evm_revert', { session, snapshotId: snap.snapshotId }, sessions).catch(() => {})
			}
		}
		return
	}

	// Mode 2: arbitrary tool names and untrusted payloads.
	const toolName = provider.consumeString(32)
	const raw = provider.consumeRemainingAsString()
	let parsed = raw
	try {
		parsed = JSON.parse(raw)
	} catch {
		// Pass raw string directly to stress schema boundary validation.
	}
	if (toolName === 'evm_create_session' || toolName === 'evm_close_session') return
	try {
		await executeTool(toolName, parsed, sessions)
	} catch (error) {
		if (!(error instanceof Error)) {
			throw new Error(`executeTool threw non-Error: ${String(error)}`)
		}
	}
}
