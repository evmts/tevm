import assert from 'node:assert/strict'
import { createContract, SimpleContract } from '@tevm/contract'

// This file runs unmodified in two separate package resolution trees.
export function exercise(definePredeploy, expectedError) {
	const humanReadableAbi = ['constructor(uint256 initial)', 'function value(uint256 key) view returns (uint256)']
	const contract = createContract({ name: 'Counter', humanReadableAbi, bytecode: '0x6000' })
	const deploy = contract.deploy(7n)
	assert.deepEqual(deploy, { args: [7n], bytecode: '0x6000', abi: contract.abi })
	const empty = createContract({ name: 'Empty', abi: [], bytecode: '0x6000' })
	assert.deepEqual(empty.deploy(), { abi: [], bytecode: '0x6000' })
	assert.throws(
		() => createContract({ name: 'Missing', humanReadableAbi }).deploy(7n),
		(error) =>
			error.constructor === expectedError && /Bytecode is required to generate deploy data/.test(error.message),
	)

	const address = '0x1111111111111111111111111111111111111111'
	const code = '0x6001'
	const first = contract.withCode(code).withAddress(address)
	const second = contract.withAddress(address).withCode(code)
	assert.equal(contract.address, undefined)
	assert.equal(contract.code, undefined)
	assert.deepEqual(first.deploy(7n), deploy)
	const read = first.read.value(2n)
	assert.deepEqual(read, second.read.value(2n))
	assert.equal(read.to, address)
	assert.equal(read.code, code)
	assert.deepEqual(read.args, [2n])

	const generated = definePredeploy(SimpleContract.withAddress(address))
	const predeploy = generated.predeploy()
	assert.deepEqual(predeploy, { address })
	assert.equal(generated.contract.deployedBytecode, SimpleContract.deployedBytecode)
	assert.equal(generated.contract.read.get().to, address)
	return {
		deploy,
		read,
		predeploy,
		runtime: generated.contract.deployedBytecode,
		write: generated.contract.write.set(7n),
	}
}
