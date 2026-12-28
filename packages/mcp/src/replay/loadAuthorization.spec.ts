import { readFileSync } from 'node:fs'
import { privateKeyToAccount } from 'viem/accounts'
import { expect, it } from 'vitest'
import { loadAuthorization } from './loadAuthorization.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { parseReplay } from './parseReplay.js'
import { resolveAuthorization } from './resolveAuthorization.js'
import { runReplay } from './runReplay.js'
import type { MinedTransaction } from './types.js'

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
const signer = authority.address.toLowerCase()

/** Applies authorizations to an account, as the engine holds it when the transaction starts. */
const apply = async (
	account: { balance: string; nonce: string; code: string },
	items: ReturnType<typeof delegate>[],
	{ from = target, chain = chainId }: { from?: string; chain?: number } = {},
) => {
	const signed = await loadAuthorization({ nonce: '0x0', authorizationList: await Promise.all(items.map(wire)) }, chain)
	const values: Record<string, string> = {
		eth_getBalance: account.balance,
		eth_getTransactionCount: account.nonce,
		eth_getCode: account.code,
	}
	const transaction = { from, data: '0x', value: '0x0', gas: '0x1', ...(signed ? { signed } : {}) } as MinedTransaction
	return (await resolveAuthorization({ request: async (method) => values[method] }, transaction)).authorization
}
const funded = { balance: '0x1', nonce: '0x5', code: '0x' }

it('ignores a transaction without authorizations', async () => {
	expect(await loadAuthorization({}, chainId)).toBeUndefined()
	expect(await apply(funded, [])).toBeUndefined()
})

it.each([
	['used', 4],
	['future', 6],
])('charges for an authorization with a %s nonce but does not apply it', async (_name, nonce) => {
	expect(await apply(funded, [delegate(nonce)])).toEqual({ gas: '0x61a8', refund: '0x0', warm: [signer], accounts: [] })
})

it('applies authorizations in order', async () => {
	expect(await apply(funded, [delegate(5), delegate(6, `0x${'0'.repeat(40)}`)])).toEqual({
		gas: '0xc350',
		refund: '0x61a8',
		warm: [signer],
		accounts: [{ address: signer, code: '0x', nonce: '0x7' }],
	})
})

it('refunds the second authorization of an account that the first one created', async () => {
	const empty = { balance: '0x0', nonce: '0x0', code: '0x' }
	expect(await apply(empty, [delegate(0), delegate(1)])).toMatchObject({ gas: '0xc350', refund: '0x30d4' })
})

it('uses the nonce of the sender after the transaction started', async () => {
	expect(await apply(funded, [delegate(1)], { from: authority.address })).toMatchObject({
		accounts: [{ address: signer, nonce: '0x2' }],
	})
})

it('ignores authorizations for another chain and for accounts with code', async () => {
	expect(await apply(funded, [delegate(5)], { chain: chainId + 1 })).toMatchObject({ warm: [], accounts: [] })
	expect(await apply({ ...funded, code: '0x6000' }, [delegate(5)])).toMatchObject({ accounts: [] })
})
