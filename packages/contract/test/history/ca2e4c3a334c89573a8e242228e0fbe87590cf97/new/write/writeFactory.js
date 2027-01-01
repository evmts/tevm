import { createFunctionActionCreators } from '../functionActionFactory.js'

const WRITE_MUTABILITIES = new Set(['payable', 'nonpayable'])

/**
 * Creates write action creators from contract parameters for payable and nonpayable functions.
 *
 * @param {object} params - The parameters for creating write action creators.
 * @param {import('@tevm/utils').Abi} params.methods - The ABI of the contract methods.
 * @param {import('@tevm/utils').Abi} params.errors - The ABI of the contract errors.
 * @param {import('@tevm/utils').Hex} [params.code] - The runtime bytecode of the contract (optional).
 * @param {import('@tevm/utils').Address} [params.address] - The address of the deployed contract (optional).
 * @returns {Record<string, unknown>} An object containing write action creators for each payable and nonpayable function in the ABI.
 *
 * @example
 * ```javascript
 * import { writeFactory } from './writeFactory.js'
 *
 * const writeActions = writeFactory({ methods: abi, errors: [], address: '0x0000000000000000000000000000000000000001' })
 * ```
 */
export const writeFactory = ({ methods, errors, address, code }) =>
	createFunctionActionCreators({ methods, errors, mutabilities: WRITE_MUTABILITIES, address, code })
