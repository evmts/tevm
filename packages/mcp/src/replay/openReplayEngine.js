import { createWasmBackend } from '@evmts/zevm/browser'
import { createEngineFetch } from './createEngineFetch.js'
import { syncDeveloperAccounts } from './syncDeveloperAccounts.js'

/** Never requested: the engine's only transport is the state reader. */
const OFFLINE_URL = 'http://replay.invalid'

/**
 * Opens an engine positioned inside the replayed block: the parent state is lazy and every block value a contract can
 * read is set. The engine has no network access.
 *
 * This module runs unchanged in browsers, so it must not import Node built-ins.
 *
 * @param {import('./types.js').ReplayInput} input - Chain, block, transactions and state.
 * @param {WebAssembly.Module | Uint8Array<ArrayBuffer>} wasm - Engine module.
 * @returns {Promise<{request: (method: string, params?: unknown[]) => Promise<any>, close: () => void}>} JSON-RPC access.
 *
 * @example
 * ```js
 * import { loadEngineWasm } from './loadEngineWasm.js'
 * import { openReplayEngine } from './openReplayEngine.js'
 *
 * const engine = await openReplayEngine({ chainId: 1, hardfork: 'osaka', block, transaction, reader }, await loadEngineWasm())
 * engine.close()
 * ```
 */
export const openReplayEngine = async ({ chainId, hardfork, block, transaction, reader, earlier }, wasm) => {
	const backend = await createWasmBackend({
		wasm,
		chainId,
		hardfork: /** @type {any} */ (hardfork),
		fetch: createEngineFetch(reader, block),
		fork: { url: OFFLINE_URL, blockNumber: Number(BigInt(block.number) - 1n) },
	})
	let id = 0
	/** @param {string} method @param {unknown[]} [params] */
	const request = async (method, params = []) => {
		const reply = await backend.rpc(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }))
		/** @type {{result?: unknown, error?: {code: number, message: string, data?: unknown}}} */
		const { result, error } = JSON.parse(String(reply))
		if (error) throw Object.assign(new Error(`${method}: ${error.message}`), { code: error.code, data: error.data })
		return result
	}
	try {
		await request('anvil_setNextBlockTimestamp', [block.timestamp])
		await request('anvil_setCoinbase', [block.coinbase])
		await request('anvil_setPrevRandao', [block.prevRandao])
		await request('anvil_setNextBlockBaseFeePerGas', [block.baseFeePerGas])
		await request('anvil_setBlockGasLimit', [block.gasLimit])
		await request('evm_mine')
		await syncDeveloperAccounts(request, reader, [
			block.coinbase,
			transaction,
			earlier?.map((item) => item.transaction),
		])
		// The engine stops and asks for each slot it lacks. For a call with thousands of slots that takes a minute.
		for (const [address, storage] of reader.known?.() ?? [])
			for (const [slot, value] of Object.entries(storage)) await request('anvil_setStorageAt', [address, slot, value])
	} catch (error) {
		backend.close()
		throw error
	}
	return { request, close: () => backend.close() }
}
