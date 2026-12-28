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
	expect(result.nextStep).toContain('at least 30 more token units')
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
