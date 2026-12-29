import assert from 'node:assert/strict'
import test from 'node:test'
import { createRpcConnection } from '../src/internal/createRpcConnection.js'

// Plain native batches have a passthrough path; one host-handled subscription changes the path.
test('mixed subscription batch must preserve unsafe native request tokens', async () => {
	const native = []
	const sent = []
	const connection = createRpcConnection(
		{
			rpc: async (wire) => {
				native.push(wire)
				return '[{"jsonrpc":"2.0","id":1,"result":null}]'
			},
			request: async () => {
				throw new Error('unexpected filter RPC')
			},
		},
		(wire) => sent.push(wire),
	)
	try {
		const raw = '{"jsonrpc":"2.0","id":9007199254740993,"method":"native","params":[9007199254740993]}'
		await connection.rpc(`[${raw},{"jsonrpc":"2.0","id":"host","method":"eth_unsubscribe","params":["absent"]}]`)
		assert.deepEqual(native, [`[${raw}]`])
	} finally {
		await connection.close()
	}
})

test('mixed subscription batch must preserve exact native response/error data tokens', async () => {
	const sent = []
	const raw =
		'{"jsonrpc":"2.0","id":1,"error":{"code":-32042,"message":"native","data":{"n":9007199254740993,"fraction":1.0000000000000001}}}'
	const connection = createRpcConnection({ rpc: async () => `[${raw}]`, request: async () => {} }, (wire) =>
		sent.push(wire),
	)
	try {
		await connection.rpc(
			'[{"jsonrpc":"2.0","id":1,"method":"native"},{"jsonrpc":"2.0","id":"host","method":"eth_unsubscribe","params":["absent"]}]',
		)
		assert.equal(sent.length, 1)
		assert.equal(sent[0], `[${raw},{"jsonrpc":"2.0","id":"host","result":false}]`)
	} finally {
		await connection.close()
	}
})
