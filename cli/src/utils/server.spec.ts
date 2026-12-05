import type { AddressInfo } from 'node:net'
import {
	arbitrum,
	base,
	baseSepolia,
	berachain,
	hoodi,
	hyperEvm,
	ink,
	katana,
	mainnet,
	megaeth,
	monad,
	optimism,
	soneium,
	sonic,
	tempoMainnet,
	tevmDefault,
	unichain,
	worldchain,
} from '@tevm/common'
import { describe, expect, it } from 'vitest'
import { initializeServer, parseForkBlock, resolveServerChain } from './server.js'

describe('CLI server chain resolution and helpers', () => {
	describe('resolveServerChain', () => {
		it('resolves canonical EVM chains from @tevm/common beyond the legacy 17-chain list', () => {
			expect(resolveServerChain('31337')).toBe(tevmDefault)
			expect(resolveServerChain('1')).toBe(mainnet)
			expect(resolveServerChain('10')).toBe(optimism)
			expect(resolveServerChain('8453')).toBe(base)
			expect(resolveServerChain('84532')).toBe(baseSepolia)
			expect(resolveServerChain('42161')).toBe(arbitrum)
			expect(resolveServerChain('130')).toBe(unichain)
			expect(resolveServerChain('143')).toBe(monad)
			expect(resolveServerChain('146')).toBe(sonic)
			expect(resolveServerChain('480')).toBe(worldchain)
			expect(resolveServerChain('999')).toBe(hyperEvm)
			expect(resolveServerChain('1868')).toBe(soneium)
			expect(resolveServerChain('4217')).toBe(tempoMainnet)
			expect(resolveServerChain('4326')).toBe(megaeth)
			expect(resolveServerChain('57073')).toBe(ink)
			expect(resolveServerChain('80094')).toBe(berachain)
			expect(resolveServerChain('560048')).toBe(hoodi)
			expect(resolveServerChain('747474')).toBe(katana)
		})

		it('falls back to a derived custom chain definition for unregistered positive IDs', () => {
			const custom = resolveServerChain('999999991')
			expect(custom.id).toBe(999999991)
			expect(custom.name).toBe('ZEVM 999999991')
		})

		it('rejects negative, fractional, or non-numeric chain IDs', () => {
			for (const invalid of ['-1', '1.5', 'abc', '9007199254740992']) {
				expect(() => resolveServerChain(invalid)).toThrow('Chain ID must be an unsigned safe integer')
			}
		})
	})

	describe('parseForkBlock', () => {
		it('parses non-negative safe integers and rejects invalid values', () => {
			expect(parseForkBlock('0')).toBe(0)
			expect(parseForkBlock('21000000')).toBe(21000000)
			for (const invalid of ['-5', '12.34', 'not-a-number', '9007199254740992']) {
				expect(() => parseForkBlock(invalid)).toThrow('Fork block must be a non-negative safe integer')
			}
		})
	})

	describe('initializeServer', () => {
		it('starts a real loopback JSON-RPC server on an ephemeral port with a modern chain ID', async () => {
			const { client, server } = await initializeServer({
				port: 0,
				host: '127.0.0.1',
				chainId: '130',
				forkBlockNumber: 'latest',
				loggingLevel: 'error',
				verbose: false,
			})
			try {
				expect(client.chain).toBe(unichain)
				const { port } = server.address() as AddressInfo
				const response = await fetch(`http://127.0.0.1:${port}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
				})
				const payload = (await response.json()) as { result: string }
				expect(payload.result).toBe('0x82')
			} finally {
				await new Promise<void>((resolve) => server.close(() => resolve()))
				await client.tevmClose()
			}
		})
	})
})
