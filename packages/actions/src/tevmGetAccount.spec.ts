import type { JsonValue } from '@tevm/node'
import { describe, expect, it } from 'vitest'
import type { RpcClient } from './TevmActions.js'
import { tevmGetAccount } from './tevmGetAccount.js'

const address = '0x0000000000000000000000000000000000000001'
const account = { balance: '0x0', nonce: '0x1', code: '0x' }

const read = (response: JsonValue) => {
	const client: RpcClient = {
		request: async (request) => {
			expect(JSON.parse(JSON.stringify(request))).toStrictEqual({ method: 'zevm_getAccount', params: [address] })
			return JSON.parse(JSON.stringify(response))
		},
	}
	return tevmGetAccount(client, { address })
}

describe('tevmGetAccount response decoding', () => {
	it('preserves mixed-case bytecode, short quantities and padded storage words', async () => {
		const storage = { '0x0': '0xF', [`0x${'00'.repeat(32)}`]: `0x${'aB'.repeat(32)}` }
		const response = { ...account, code: '0x60aB', storage }
		await expect(read(response)).resolves.toStrictEqual({
			address,
			balance: 0n,
			nonce: 1n,
			deployedBytecode: response.code,
			storage,
		})
	})

	it('decodes empty code with absent or null storage', async () => {
		for (const response of [account, { ...account, storage: null }]) {
			await expect(read(response)).resolves.toMatchObject({ deployedBytecode: '0x', storage: {} })
		}
	})

	it.each([null, 42, '6000', '0xGG', '0xabc'])('rejects invalid bytecode %j', async (code) => {
		await expect(read({ ...account, code })).rejects.toThrow(
			new Error(`zevm_getAccount returned invalid code for ${address}`),
		)
	})

	it.each([false, '0x', [], ['0x01']].map((storage) => ({ storage })))(
		'rejects non-map storage %j',
		async ({ storage }) => {
			await expect(read({ ...account, storage })).rejects.toThrow(
				new Error(`zevm_getAccount returned invalid storage for ${address}`),
			)
		},
	)

	it.each(['0x', '1', '0xg', `0x${'0'.repeat(65)}`])('rejects invalid slots and values %j', async (hex) => {
		await expect(read({ ...account, storage: { [hex]: '0x1' } })).rejects.toThrow(
			new Error(`zevm_getAccount returned invalid storage key for ${address}`),
		)
		await expect(read({ ...account, storage: { '0x0': hex } })).rejects.toThrow(
			new Error(`zevm_getAccount returned invalid storage value for ${address} at 0x0`),
		)
	})

	it('rejects a non-string value after a valid slot', async () => {
		const storage = { '0x0': '0x1', '0x1': null }
		await expect(read({ ...account, storage })).rejects.toThrow(
			new Error(`zevm_getAccount returned invalid storage value for ${address} at 0x1`),
		)
	})
})
