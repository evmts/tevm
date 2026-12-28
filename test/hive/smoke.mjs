import { existsSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const checks = {
	web3_clientVersion: (result) => typeof result === 'string' && result.trim().length > 0,
	eth_chainId: quantity,
	eth_blockNumber: quantity,
	engine_exchangeCapabilities: (result) =>
		Array.isArray(result) && result.every((item) => typeof item === 'string' && item.trim().length > 0),
}

function quantity(value) {
	return typeof value === 'string' && /^0x(0|[1-9a-f][0-9a-f]*)$/.test(value)
}

/** Apply the same transport, envelope and result checks to readiness and smoke requests. */
export async function checkRpc(url, method, fetchRpc = fetch, timeoutMs = 5000) {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(new Error('RPC request timed out')), timeoutMs)
	let response
	try {
		const params = method === 'engine_exchangeCapabilities' ? [[]] : []
		const http = await fetchRpc(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
			signal: controller.signal,
			redirect: 'error',
		})
		response = await http.text()
		const rpc = JSON.parse(response)
		const ok = http.ok && rpc?.jsonrpc === '2.0' && rpc.id === 1 && !('error' in rpc) && checks[method](rpc.result)
		return { method, ok, response, status: http.status }
	} catch (error) {
		return { method, ok: false, response: response ?? error.message }
	} finally {
		clearTimeout(timer)
	}
}

/** Collect each response even when an earlier check failed. */
export async function smokeReport(rpc, fetchRpc = fetch) {
	const results = []
	for (const method of Object.keys(checks)) results.push(await checkRpc(rpc, method, fetchRpc))
	return { suite: 'smoke', rpc, checks: results, ok: results.every((result) => result.ok) }
}

if (
	process.argv[1] &&
	existsSync(process.argv[1]) &&
	realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
	const url = process.env.TEVM_RPC_URL
	if (process.argv[2] === '--ready') {
		const check = await checkRpc(url, 'web3_clientVersion', fetch, 1000)
		process.exitCode = check.ok ? 0 : 1
	} else {
		const report = await smokeReport(url)
		console.log(JSON.stringify(report))
		process.exitCode = report.ok ? 0 : 1
	}
}
