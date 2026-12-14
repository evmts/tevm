import { createMemoryClient } from '@tevm/memory-client'
import { keccak256 } from 'viem'
import { expect, it } from 'vitest'
import { restoreSessionTransactions, saveSessionTransactions } from './session-transactions.js'

const to = '0x0000000000000000000000000000000000000b0b'

it('restores signed deployments and future nonces and drops only mined entries', async () => {
	const client = createMemoryClient({ mining: { auto: false } })
	const reopened = createMemoryClient({ mining: { auto: false } })
	try {
		const deployment = await client.tevmDeploy({
			bytecode: '0x600a600c600039600a6000f3602a60005260206000f3',
			addToMempool: true,
		})
		const future = await client.tevmCall({ to, value: 7n, nonce: 2n, gas: 21000n, addToMempool: true })
		const saved = await saveSessionTransactions(client)
		expect(saved.map((raw) => keccak256(raw))).toEqual([deployment.txHash, future.txHash])
		await restoreSessionTransactions(reopened, saved)
		await reopened.tevmMine()
		const created = await reopened.getTransactionReceipt({ hash: deployment.txHash! })
		expect(created.transactionHash).toBe(deployment.txHash)
		expect(created.contractAddress).toBeTruthy()
		expect(await saveSessionTransactions(reopened, saved)).toEqual([saved[1]])
		expect(await reopened.getBalance({ address: to })).toBe(0n)
		await reopened.tevmCall({ to, value: 1n, nonce: 1n, gas: 21000n, addToMempool: true })
		await reopened.tevmMine()
		expect(await reopened.getBalance({ address: to })).toBe(8n)
		expect(await saveSessionTransactions(reopened, saved)).toEqual([])
	} finally {
		await Promise.all([client.tevmClose(), reopened.tevmClose()])
	}
})
