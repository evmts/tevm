import { createContract, SimpleContract } from '@tevm/contract'

const counter = createContract({
	name: 'Counter',
	humanReadableAbi: ['constructor(uint256 initial)', 'function value(uint256 key) view returns (uint256)'] as const,
	bytecode: '0x6000',
})
counter.deploy(7n)
counter.read.value(2n)
const address = '0x1111111111111111111111111111111111111111'
const bound = counter.withCode('0x6001').withAddress(address)
const _literal: typeof address = bound.address
bound.read.value(7n)
SimpleContract.write.set(42n)

// @ts-expect-error The constructor takes a uint256.
counter.deploy('wrong')
// @ts-expect-error The read method takes a uint256.
bound.read.value('wrong')
// @ts-expect-error Absent methods must not become an index signature.
bound.read.missing()
// @ts-expect-error Generated bindings retain ABI argument types too.
SimpleContract.write.set('wrong')
