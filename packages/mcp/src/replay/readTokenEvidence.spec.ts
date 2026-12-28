import { afterAll, beforeAll, expect, it } from 'vitest'
import { startUpstream } from '../__fixtures__/upstream.js'
import { createSessionManager } from '../createSessionManager.js'
import { executeTool } from '../executeTool.js'

let chain: Awaited<ReturnType<typeof startUpstream>>
let token: `0x${string}`
const sessions = createSessionManager()

beforeAll(async () => {
	chain = await startUpstream()
	token = await chain.deploy('OldToken')
	await chain.fail(token, chain.encode('OldToken', 'mint', [chain.sender, 50n]))
})
afterAll(async () => {
	await sessions.closeAll()
	await chain.close()
})

const explain = (transactionHash: string): Promise<any> =>
	executeTool('evm_explain_revert', { url: chain.url, transactionHash, abiLookup: 'none' }, sessions)

it('gives the balance when a token fails without a message', async () => {
	const result = await explain(await chain.fail(token, chain.encode('OldToken', 'transfer', [chain.other, 80n])))
	expect(result.cause.kind).toBe('invalidOpcode')
	expect(result.evidence.token).toMatchObject({ balance: '50', needed: '80', shortOf: 'balance' })
	expect(result.summary).toContain('held 50 token units and needed 80')
	expect(result.nextStep).toMatch(/succeeds with 30 more token units in 0x\w{40}\. It then uses \d+ gas/)
})

it('gives the allowance when the balance is enough', async () => {
	const data = chain.encode('OldToken', 'transferFrom', [chain.sender, chain.other, 30n])
	const hash = await chain.send({ from: chain.other, to: token, data })
	await chain.mine()
	const result = await explain(hash)
	expect(result.evidence.token).toMatchObject({ balance: '50', allowance: '0', needed: '30', shortOf: 'allowance' })
	expect(result.nextStep).toMatch(/succeeds with an approval of 30 token units from 0x\w{40} first/)
	expect(result.offlineReplayVerified).toBe(true)
})

it('proves that an existing allowance must be cleared first', async () => {
	await chain.fail(token, chain.encode('OldToken', 'approve', [chain.other, 5n]))
	const result = await explain(await chain.fail(token, chain.encode('OldToken', 'approve', [chain.other, 9n])))
	expect(result.cause.kind).toBe('emptyRevert')
	expect(result.evidence.token).toMatchObject({ allowance: '5', needed: '9', replacesAllowance: true })
	expect(result.nextStep).toContain('succeeds with the current allowance of 5 set to 0 first')
})

it('tests a reset before the approval when the token refuses a new allowance', async () => {
	await chain.fail(token, chain.encode('OldToken', 'approve', [chain.other, 0n]))
	await chain.fail(token, chain.encode('OldToken', 'approve', [chain.other, 5n]))
	const data = chain.encode('OldToken', 'transferFrom', [chain.sender, chain.other, 30n])
	const hash = await chain.send({ from: chain.other, to: token, data })
	await chain.mine()
	const result = await explain(hash)
	expect(result.evidence.token).toMatchObject({ allowance: '5', needed: '30', shortOf: 'allowance' })
	expect(result.probes.slice(-2).map((probe: any) => probe.result)).toEqual(['still reverts', 'succeeds'])
	expect(result.nextStep).toMatch(/allowance of 5 set to 0 first, and then an approval of 30 token units from/)
})

it('gives the balance at the failing call when an earlier call changed it', async () => {
	const probe = await chain.deploy('Probe')
	const result = await explain(
		await chain.fail(probe, chain.encode('Probe', 'mintThenTransfer', [token, chain.other, 25n, 50n])),
	)
	expect(result.evidence.token).toMatchObject({ balance: '0', balanceAtFailure: '25', shortOf: 'balance' })
	expect(result.summary).toMatch(/At the failing call, 0x\w{40} held 25 token units and needed 50/)
	expect(result.nextStep).toMatch(/succeeds with 25 more token units in 0x\w{40}\./)
})

it('does not suggest more tokens when a test shows that they do not help', async () => {
	const probe = await chain.deploy('Probe')
	const result = await explain(await chain.fail(probe, chain.encode('Probe', 'transfer', [chain.other, 5n])))
	expect(result.summary).toContain('"paused"')
	expect(result.probes).toContainEqual(
		expect.objectContaining({ change: expect.stringContaining('5 more token units'), result: 'still reverts' }),
	)
	expect(result.nextStep).toContain('Find this message in the contract source')
})
