import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

// Committed oracle for the 5b5e8d2 capture. Compare only deterministic execution
// fields. Timestamps, block hashes and fee suggestions can differ by provider.
const expected = '5120d046f8299491d4d431815318a6da5bf67d7ac37495caec969084286b42d8'

const hex = (value, name) => {
	assert.equal(typeof value, 'string', `Missing or invalid ${name}`)
	assert.match(value, /^0x[0-9a-f]+$/i, name)
	return value
}

const comparable = (method, value) => {
	if (method === 'eth_getBlockByNumber') return [hex(value.number, 'number'), hex(value.gasLimit, 'gasLimit')]
	if (method === 'eth_maxPriorityFeePerGas') {
		hex(value, method)
		return null
	}
	if (method === 'eth_getTransactionReceipt') {
		assert.ok(Array.isArray(value.logs), 'receipt logs')
		return [
			hex(value.status, 'status'),
			hex(value.transactionHash, 'transactionHash'),
			value.contractAddress === null ? null : hex(value.contractAddress, 'contractAddress'),
			hex(value.blockNumber, 'blockNumber'),
			hex(value.gasUsed, 'gasUsed'),
			value.logs.map(({ address, topics, data }) => [address, topics, data]),
		]
	}
	return value
}

/** Validate every provider, including EDR, against the same pinned execution results. */
export function checkAnswers(results, provider) {
	const normalized = results.map(([method, value]) => [method, comparable(method, value)])
	const digest = createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
	assert.equal(digest, expected, `${provider} replay changed an execution result`)
	return digest
}
