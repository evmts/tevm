import { getAddress, isHex } from '@tevm/utils'

/**
 * Defines an addressed contract whose runtime code can be installed in native state.
 * Validates both the contract address and non-empty even-length hex `deployedBytecode`.
 * @type {import('./DefinePredeployFn.js').DefinePredeployFn}
 * @example
 * ```ts
 * import { definePredeploy } from 'tevm/predeploys'
 * import { createMemoryClient } from 'tevm'
 * import { createContract } from 'tevm/contract'
 *
 * const predeploy = definePredeploy(
 *   createContract({
 *     name: 'PredeployExample',
 *     humanReadableAbi: ['function foo() external pure returns (uint256)'],
 *     bytecode: '0x600a600c600039600a6000f3602a60005260206000f3',
 *     deployedBytecode: '0x602a60005260206000f3',
 *   }).withAddress(`0x${'23'.repeat(20)}`),
 * )
 *
 * const client = createMemoryClient()
 * await client.tevmSetAccount({
 *   address: predeploy.contract.address,
 *   deployedBytecode: predeploy.contract.deployedBytecode,
 * })
 * await client.tevmClose()
 * ```
 */
export const definePredeploy = (contract) => {
	if (!contract || typeof contract !== 'object') {
		throw new TypeError('definePredeploy requires a contract object with address and deployedBytecode')
	}
	const address = getAddress(contract.address)
	if (
		typeof contract.deployedBytecode !== 'string' ||
		!isHex(contract.deployedBytecode, { strict: true }) ||
		contract.deployedBytecode.length <= 2 ||
		contract.deployedBytecode.length % 2 !== 0
	) {
		throw new TypeError(`Predeploy at ${address} requires non-empty even-length hex deployedBytecode`)
	}
	return {
		contract,
		predeploy: () => ({
			address,
		}),
	}
}
