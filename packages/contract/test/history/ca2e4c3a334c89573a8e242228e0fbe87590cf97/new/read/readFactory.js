import { createFunctionActionCreators } from '../functionActionFactory.js'

const READ_MUTABILITIES = new Set(['view', 'pure'])

/**
 * Creates read action creators from contract parameters for view and pure functions.
 *
 * @param {object} params - The parameters for creating read action creators.
 * @param {import('@tevm/utils').Abi} params.methods - The ABI of the contract methods.
 * @param {import('@tevm/utils').Abi} params.errors - The ABI of the contract errors.
 * @param {import('@tevm/utils').Hex} [params.code] - The runtime bytecode of the contract (optional).
 * @param {import('@tevm/utils').Address} [params.address] - The address of the deployed contract (optional).
 * @returns {Record<string, unknown>} An object containing read action creators for each view and pure function in the ABI.
 *
 * @example
 * ```javascript
 * import { readFactory } from './readFactory.js'
 *
 * const readActions = readFactory({ methods: abi, errors: [], address: '0x0000000000000000000000000000000000000001' })
 * ```
 */
export const readFactory = ({ methods, errors, address, code }) =>
	createFunctionActionCreators({ methods, errors, mutabilities: READ_MUTABILITIES, address, code })
