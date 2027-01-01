// A real native upstream in another process whose availability the parent controls over IPC:
// send a mode ('healthy' | 'http-503' | 'rate-limit' | 'disconnect') and wait for the echo.
// The echo reports how many requests failed since the previous mode change.
const { createServer } = require('node:http')
const { NativeNode } = require('@evmts/zevm')
const node = new NativeNode()
const call = (method, params) => {
	const response = JSON.parse(node.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })))
	if (response.error) throw new Error(`${method}: ${response.error.message}`)
}
// Same nonzero balance (0x2a), nonce (0x7), code and slot 0 (0x2a) on each account.
// The code returns storage slot 0, so a call needs both remote code and remote storage.
for (const suffix of ['0123', '0456', '0789']) {
	const address = `0x${suffix.padStart(40, '0')}`
	call('anvil_setBalance', [address, '0x2a'])
	call('anvil_setNonce', [address, '0x7'])
	call('anvil_setCode', [address, '0x60005460005260206000f3'])
	call('anvil_setStorageAt', [address, '0x0', '0x2a'])
}
call('evm_mine', [])
let mode = 'healthy'
let failed = 0
const server = createServer(async (req, res) => {
	let body = ''
	for await (const chunk of req) body += chunk
	if (mode !== 'healthy') failed++
	if (mode === 'disconnect') return void res.destroy()
	if (mode === 'http-503') return void res.writeHead(503).end('Service Unavailable')
	if (mode === 'rate-limit')
		return void res
			.writeHead(200, { 'content-type': 'application/json' })
			.end(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(body).id, error: { code: -32005, message: 'rate limited' } }))
	const response = node.rpc(body)
	res.writeHead(response === null ? 204 : 200, { 'content-type': 'application/json' }).end(response)
})
process.on('disconnect', () => process.exit())
process.on('message', (next) => {
	const report = { mode: next, failed }
	mode = next
	failed = 0
	process.send(report)
})
server.listen(0, '127.0.0.1', () => process.send({ url: `http://127.0.0.1:${server.address().port}` }))
process.on('SIGTERM', () => {
	server.close(() => {
		node.close()
		process.disconnect()
	})
	server.closeAllConnections()
})
