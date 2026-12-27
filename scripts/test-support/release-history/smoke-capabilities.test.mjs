import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyNativeAsyncRpc, verifyNativeRpc } from '../../verify-published-zevm.mjs'

// Tests of the production smoke validator, not claims about a real native backend.
const hash = `0x${'ab'.repeat(32)}`
function native(change = {}) {
	const calls = [],
		values = {
			eth_newBlockFilter: '0x1',
			eth_uninstallFilter: true,
			evm_setAutomine: null,
			eth_accounts: [`0x${'11'.repeat(20)}`, `0x${'22'.repeat(20)}`],
			eth_sendTransaction: hash,
			eth_getTransactionByHash: { hash },
			...change,
		}
	return {
		calls,
		rpc(input) {
			const request = JSON.parse(input)
			calls.push(request)
			return JSON.stringify({ jsonrpc: '2.0', id: request.id, result: values[request.method] })
		},
	}
}
test('bb28e323c5da645273c19689099ef70c108bbcc0: smoke validator checks pending transaction, not just send success', () => {
	const backend = native()
	verifyNativeRpc(backend)
	assert.deepEqual(
		backend.calls.map((x) => x.method),
		[
			'eth_newBlockFilter',
			'eth_uninstallFilter',
			'evm_setAutomine',
			'eth_accounts',
			'eth_sendTransaction',
			'eth_getTransactionByHash',
		],
	)
	assert.deepEqual(backend.calls[1].params, ['0x1'])
	assert.deepEqual(backend.calls[2].params, [false])
	assert.deepEqual(backend.calls.at(-1).params, [hash])
	for (const change of [
		{ eth_newBlockFilter: 'not-a-filter' },
		{ eth_uninstallFilter: false },
		{ eth_sendTransaction: '0x1234' },
		{ eth_getTransactionByHash: null },
		{ eth_getTransactionByHash: { hash: `0x${'cd'.repeat(32)}` } },
	])
		assert.throws(() => verifyNativeRpc(native(change)))
	assert.throws(
		() =>
			verifyNativeRpc({ rpc: () => JSON.stringify({ error: { code: -32601, message: 'fixture missing method' } }) }),
		/eth_newBlockFilter/,
	)
})
test('async smoke validator requires rpcAsync, successful JSON and canonical hex chain quantity', async () => {
	await assert.rejects(verifyNativeAsyncRpc({}), /must expose rpcAsync/)
	await assert.rejects(verifyNativeAsyncRpc({ rpcAsync: async () => '{bad JSON' }), SyntaxError)
	await assert.rejects(
		verifyNativeAsyncRpc({ rpcAsync: async () => JSON.stringify({ error: { code: -32601 } }) }),
		/rpcAsync eth_chainId/,
	)
	await assert.rejects(verifyNativeAsyncRpc({ rpcAsync: async () => JSON.stringify({ result: '31337' }) }))
	let request
	await verifyNativeAsyncRpc({
		rpcAsync: async (input) => {
			request = JSON.parse(input)
			return JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x7a69' })
		},
	})
	assert.deepEqual(request, { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] })
})
