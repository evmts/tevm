#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// TEVM's server needs block filters, deployments look up pending transactions by hash,
// Node runtimes dispatch via rpcAsync, and browser/light-client bundles ship alongside
// the package. Exercise the published artifacts before promoting or publishing.
/** @param {{rpc: (input: string) => string}} native */
export function verifyNativeRpc(native) {
	/** @param {string} method @param {unknown[]} [params] */
	const rpc = (method, params = []) => {
		const response = JSON.parse(native.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })))
		assert.ok(!response.error, `${method}: ${JSON.stringify(response.error)}`)
		return response.result
	}
	const filter = rpc('eth_newBlockFilter')
	assert.match(filter, /^0x[0-9a-f]+$/i)
	assert.equal(rpc('eth_uninstallFilter', [filter]), true)
	rpc('evm_setAutomine', [false])
	const [from, to] = rpc('eth_accounts')
	const hash = rpc('eth_sendTransaction', [{ from, to, value: '0x1', gas: '0x5208' }])
	assert.match(hash, /^0x[0-9a-f]{64}$/i)
	assert.equal(
		rpc('eth_getTransactionByHash', [hash])?.hash,
		hash,
		'eth_getTransactionByHash must return the pending transaction',
	)
}

/** @param {{rpcAsync?: (input: string) => Promise<string>}} native */
export async function verifyNativeAsyncRpc(native) {
	assert.equal(typeof native.rpcAsync, 'function', 'NativeNode must expose rpcAsync')
	const raw = await native.rpcAsync(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }))
	const response = JSON.parse(raw)
	assert.ok(!response.error, `rpcAsync eth_chainId: ${JSON.stringify(response.error)}`)
	assert.match(response.result, /^0x[0-9a-f]+$/i)
}

/** @param {NodeJS.Require} requireFromScratch */
export async function verifyBrowserArtifacts(requireFromScratch) {
	const browserEntry = requireFromScratch.resolve('@evmts/zevm/browser')
	const browser = await import(pathToFileURL(browserEntry).href)
	assert.equal(typeof browser.createWasmBackend, 'function', '@evmts/zevm/browser must export createWasmBackend')
	assert.equal(
		typeof browser.createWasmLightClient,
		'function',
		'@evmts/zevm/browser must export createWasmLightClient',
	)

	const wasmPath = requireFromScratch.resolve('@evmts/zevm/zevm.wasm')
	const wasmModule = await WebAssembly.compile(readFileSync(wasmPath))
	const wasmExports = new Set(WebAssembly.Module.exports(wasmModule).map((e) => e.name))
	for (const symbol of ['zevm_node_begin', 'zevm_node_step', 'zevm_node_respond']) {
		assert.ok(wasmExports.has(symbol), `@evmts/zevm/zevm.wasm must export ${symbol}`)
	}

	const lightWasmPath = requireFromScratch.resolve('@evmts/zevm/zevm-light.wasm')
	const lightWasmModule = await WebAssembly.compile(readFileSync(lightWasmPath))
	const lightExports = new Set(WebAssembly.Module.exports(lightWasmModule).map((e) => e.name))
	assert.ok(lightExports.has('zevm_light_create'), '@evmts/zevm/zevm-light.wasm must export zevm_light_create')
}

function resolveExpectedVersion(argv) {
	const flagIndex = argv.indexOf('--version')
	if (flagIndex !== -1 && argv[flagIndex + 1]) {
		return argv[flagIndex + 1]
	}
	if (process.env.TEVM_ZEVM_VERSION) {
		return process.env.TEVM_ZEVM_VERSION
	}
	return JSON.parse(readFileSync(new URL('../../zevm/npm/zevm/package.json', import.meta.url), 'utf8')).version
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
	const version = resolveExpectedVersion(process.argv.slice(2))
	const scratch = mkdtempSync(join(tmpdir(), 'tevm-published-zevm-'))
	try {
		execFileSync(
			'npm',
			[
				'install',
				'--prefix',
				scratch,
				'--ignore-scripts',
				'--no-audit',
				'--no-fund',
				'--no-save',
				`@evmts/zevm@${version}`,
			],
			{ stdio: 'inherit' },
		)
		const requireFromScratch = createRequire(join(scratch, 'package.json'))
		const entry = requireFromScratch.resolve('@evmts/zevm')
		// The package supports a local development override. Publication must load the installed binary.
		delete process.env.ZEVM_NATIVE_PATH
		const { NativeNode } = await import(pathToFileURL(entry).href)
		const native = new NativeNode()
		try {
			verifyNativeRpc(native)
			await verifyNativeAsyncRpc(native)
			await verifyBrowserArtifacts(requireFromScratch)
			console.log(
				`Published @evmts/zevm@${version} passed TEVM native (sync + rpcAsync), browser fork WASM, and light-client WASM checks`,
			)
		} finally {
			native.close()
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true })
	}
}
