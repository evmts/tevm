import { expect, it } from 'vitest'
import { createRpcConnection } from './createRpcConnection.js'
import { parseLossless } from './parseLossless.js'

it('retains number lexemes without treating user objects or strings as raw tokens', () => {
	const input = '[null,true,1,-0,1e500,0.000000000000000001,{"rawJSON":"1","i":9007199254740993},"-0"]'
	expect(JSON.stringify(parseLossless(input))).toBe(input)
	expect(() => parseLossless('[01]')).toThrow(SyntaxError)
})

it('keeps native request and response numbers intact on either side of a host unsubscribe', async () => {
	const sent: string[] = []
	const received: string[] = []
	const conn = createRpcConnection(
		{
			rpc: async (wire: string) => {
				received.push(wire)
				return '[{"jsonrpc":"2.0","id":9007199254740993,"result":1.0000000000000001}]'
			},
			request: async () => {
				throw Error('unexpected subscription request')
			},
		},
		(wire) => sent.push(wire),
	)
	const native = '{"jsonrpc":"2.0","id":9007199254740993,"method":"native","params":[-0,1e500]}'
	const host = '{"jsonrpc":"2.0","id":2,"method":"eth_unsubscribe","params":["missing"]}'
	try {
		await conn.rpc(`[${native},${host},${native}]`)
		expect(received).toEqual([`[${native}]`, `[${native}]`])
		const reply = '{"jsonrpc":"2.0","id":9007199254740993,"result":1.0000000000000001}'
		expect(sent).toEqual([`[${reply},{"jsonrpc":"2.0","id":2,"result":false},${reply}]`])
	} finally {
		await conn.close()
	}
})
