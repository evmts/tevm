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

const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/**
 * Check that every optional package reachable from a published package exists on the registry.
 * npm installs only the host's platform package, but Yarn resolves every platform's package
 * and fails the whole install when one is absent. This reads metadata and sends one HEAD
 * request per archive. It downloads and runs nothing.
 * @param {string} name
 * @param {string} version
 * @param {{ registryUrl?: string, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string[]>} Every checked `name@version`, the root first.
 */
export async function verifyOptionalClosure(
	name,
	version,
	{ registryUrl = process.env.npm_config_registry || 'https://registry.npmjs.org', fetchImpl = fetch } = {},
) {
	const registry = registryUrl.replace(/\/+$/, '')
	const origin = new URL(registry).origin
	/** @type {string[]} */
	const problems = []
	/** @type {Set<string>} */
	const checked = new Set()
	const pending = [{ name, version, from: 'the release' }]
	for (const item of pending) {
		const id = `${item.name}@${item.version}`
		if (checked.has(id)) continue
		if (typeof item.version !== 'string' || !exactVersion.test(item.version)) {
			problems.push(`${item.from}: ${item.name} must pin one exact version, got ${JSON.stringify(item.version)}`)
			continue
		}
		checked.add(id)
		if (checked.size > 256) throw new Error(`Optional dependency closure of ${name}@${version} exceeds 256 packages`)
		try {
			const response = await fetchImpl(`${registry}/${item.name.replace('/', '%2F')}/${item.version}`)
			if (!response.ok) {
				problems.push(`${id} (optional dependency of ${item.from}): registry metadata returned HTTP ${response.status}`)
				continue
			}
			const metadata = /** @type {Record<string, any>} */ (await response.json())
			if (metadata.name !== item.name || metadata.version !== item.version) {
				problems.push(`${id}: registry metadata describes ${metadata.name}@${metadata.version}`)
				continue
			}
			const tarball = metadata.dist?.tarball
			if (typeof tarball !== 'string' || !URL.canParse(tarball) || new URL(tarball).origin !== origin) {
				problems.push(`${id}: archive URL ${JSON.stringify(tarball)} is not on ${origin}`)
			} else {
				const head = await fetchImpl(tarball, { method: 'HEAD' })
				if (!head.ok) problems.push(`${id}: archive ${tarball} returned HTTP ${head.status}`)
			}
			if (typeof metadata.dist?.integrity !== 'string' || !metadata.dist.integrity.startsWith('sha512-')) {
				problems.push(`${id}: registry metadata has no sha512 integrity`)
			}
			for (const [dependency, spec] of Object.entries(metadata.optionalDependencies ?? {})) {
				pending.push({ name: dependency, version: spec, from: id })
			}
		} catch (error) {
			problems.push(`${id}: registry lookup errored (${/** @type {Error} */ (error).message})`)
		}
	}
	if (problems.length) {
		throw new Error(
			`Published optional dependency closure of ${name}@${version} is incomplete:\n${problems.join('\n')}`,
		)
	}
	return [...checked]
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
	const closure = await verifyOptionalClosure('@evmts/zevm', version)
	console.log(
		`Published @evmts/zevm@${version} optional dependency closure resolves on the registry (${closure.length} packages: ${closure.join(', ')})`,
	)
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
