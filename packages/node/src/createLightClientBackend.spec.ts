import { describe, expect, it } from 'vitest'
import { createLightClientBackend } from './createLightClientBackend.js'

const endpoints = { consensusRpcUrl: 'https://beacon.test', executionRpcUrl: 'https://rpc.test' } as const

describe('createLightClientBackend against the real @evmts/zevm/browser', () => {
	it.each([
		[{ network: 'goerli' }, /Unsupported ZEVM light-client network/],
		[{ checkpoint: '0x1234' }, /checkpoint must be a 0x-prefixed 32-byte hash/],
		[{ consensusRpcUrl: 'ftp://beacon.test' }, /consensusRpcUrl must contain HTTP\(S\) URLs/],
		[{ executionRpcUrl: [] }, /executionRpcUrl must contain one to eight HTTP\(S\) URLs/],
		[{ fetch: 'nope' }, /fetch must be a function/],
	])('rejects invalid light-client options %j before loading WASM', async (override, message) => {
		await expect(createLightClientBackend({ ...endpoints, ...override } as never)).rejects.toThrow(message)
	})
})
