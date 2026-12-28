import { readFileSync } from 'node:fs'
import { privateKeyToAccount } from 'viem/accounts'
import { expect, it } from 'vitest'
import { loadAuthorization } from './loadAuthorization.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { parseReplay } from './parseReplay.js'
import { runReplay } from './runReplay.js'

const chainId = 1
const target = `0x${'11'.repeat(20)}` as const
const authority = privateKeyToAccount(`0x${'42'.repeat(32)}`)
const delegate = (nonce: number, contractAddress: `0x${string}` = target) =>
	authority.signAuthorization({ chainId, contractAddress, nonce })

// Failed mainnet transactions of type 4. The gas numbers are from their mainnet receipts.
it.each([
	['an authorization with a used nonce, which still costs gas', '0xdbf810e8', 48_157n],
	['a signer whose account is cheap to read afterwards', '0x30d83033', 55_928n],
	['a call that runs out of gas because of the authorization', '0x9f68a4b3', 123_906n],
])('matches mainnet for %s', async (_name, prefix, gasUsed) => {
	const file = new URL(`../__fixtures__/mainnet-${prefix}.json`, import.meta.url)
	const result = await runReplay(await parseReplay(readFileSync(file, 'utf8')), await loadEngineWasm())
	expect(result.differences).toEqual([])
	expect(result.outcome.status).toBe('reverted')
	expect(BigInt(result.outcome.gasUsed)).toBe(gasUsed)
})

it('keeps only authorizations that take effect', async () => {
	const account = { balance: '0x1', nonce: '0x5', code: '0x' } as const
	const reader = { account: async () => account, storage: async () => '0x0' as const }
	const wire = async (item: ReturnType<typeof delegate>) => {
		const { address, chainId, nonce, r, s, yParity } = await item
		return {
			address,
			chainId: `0x${chainId.toString(16)}`,
			nonce: `0x${nonce.toString(16)}`,
			r,
			s,
			yParity: `0x${yParity}`,
		}
	}
	const tx = async (...items: ReturnType<typeof delegate>[]) => ({
		from: target,
		nonce: '0x0',
		authorizationList: await Promise.all(items.map(wire)),
	})
	expect(await loadAuthorization({}, chainId, reader)).toBeUndefined()
	expect(await loadAuthorization(await tx(delegate(4)), chainId, reader)).toEqual({
		gas: '0x61a8',
		refund: '0x0',
		warm: [authority.address.toLowerCase()],
		accounts: [],
	})
	expect(await loadAuthorization(await tx(delegate(5)), chainId + 1, reader)).toMatchObject({ warm: [], accounts: [] })
	expect(await loadAuthorization(await tx(delegate(5), delegate(6, `0x${'0'.repeat(40)}`)), chainId, reader)).toEqual({
		gas: '0xc350',
		refund: '0x61a8',
		warm: [authority.address.toLowerCase()],
		accounts: [{ address: authority.address.toLowerCase(), code: '0x', nonce: '0x7' }],
	})
	const contract = { ...reader, account: async () => ({ ...account, code: '0x6000' as const }) }
	expect(await loadAuthorization(await tx(delegate(5)), chainId, contract)).toMatchObject({ accounts: [] })
})
