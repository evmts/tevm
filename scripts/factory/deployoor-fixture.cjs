const assert = require('node:assert/strict')
const { createTestClients } = require('@deployoor/testing')

async function main() {
	const { account, chain, walletClient, publicClient } = await createTestClients()
	assert.equal(walletClient.account.address, account.address)
	assert.ok((await publicClient.getBalance({ address: account.address })) > 0n)
	const to = '0x1111111111111111111111111111111111111111'
	const value = 10n ** 18n
	assert.equal(await publicClient.getBalance({ address: to }), 0n)
	const txHash = await walletClient.sendTransaction({ account, chain, to, value })
	const receipt = await publicClient.getTransactionReceipt({ hash: txHash })
	assert.equal(receipt.transactionHash, txHash)
	assert.equal(receipt.status, 'success')
	assert.ok(receipt.blockNumber > 0n)
	const balance = await publicClient.getBalance({ address: to })
	assert.equal(balance, value)

	// Deploy the same runtime on both engines. Empty calldata returns 42.
	// Nonempty calldata jumps to JUMPDEST at offset 14 and reverts.
	const hash = await walletClient.deployContract({
		account,
		chain,
		abi: [],
		bytecode: '0x6014600c60003960146000f336600e57602a60005260206000f35b60006000fd',
	})
	const deployment = await publicClient.getTransactionReceipt({ hash })
	assert.equal(deployment.status, 'success')
	const address = deployment.contractAddress
	assert.ok(address)
	const call = (data) => publicClient.request({ method: 'eth_call', params: [{ to: address, data }, 'latest'] })
	const answer = BigInt(await call('0x'))
	assert.equal(answer, 42n)
	// EDR disables bailOnCallFailure. A mined receipt distinguishes REVERT
	// from a successful empty result without relying on RPC error messages.
	const revertHash = await walletClient.sendTransaction({
		account,
		chain,
		to: address,
		data: '0x01',
		value: 1n,
		gas: 100_000n,
	})
	const reverted = await publicClient.getTransactionReceipt({ hash: revertHash })
	assert.equal(reverted.transactionHash, revertHash)
	assert.equal(reverted.status, 'reverted')
	assert.equal(await publicClient.getBalance({ address }), 0n)
	assert.equal(BigInt(await call('0x')), answer)
	const balanceAfterRevert = await publicClient.getBalance({ address: to })
	assert.equal(balanceAfterRevert, value)
	console.log(
		JSON.stringify({
			txHash,
			status: receipt.status,
			balance: String(balance),
			answer: String(answer),
			reverted: true,
			balanceAfterRevert: String(balanceAfterRevert),
		}),
	)
}

main().catch((error) => {
	console.error(error)
	process.exitCode = 1
})
