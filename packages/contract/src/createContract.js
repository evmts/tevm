import { InvalidBytecodeError, InvalidParamsError } from '@tevm/errors'
import { formatAbi, getAddress, parseAbi } from '@tevm/utils'
import { eventsFactory } from './event/eventFactory.js'
import { readFactory } from './read/readFactory.js'
import { writeFactory } from './write/writeFactory.js'

/**
 * @typedef {{
 *   name: string | undefined
 *   abi: import('@tevm/utils').Abi
 *   humanReadableAbi: ReadonlyArray<string>
 *   methods: import('@tevm/utils').Abi
 *   events: import('@tevm/utils').Abi
 *   errors: import('@tevm/utils').Abi
 *   address?: import('@tevm/utils').Address | undefined
 *   code?: import('@tevm/utils').Hex | undefined
 *   bytecode?: import('@tevm/utils').Hex | undefined
 *   deployedBytecode?: import('@tevm/utils').Hex | undefined
 * }} ContractSpec
 */

/**
 * Creates the `.deploy(...args)` action builder for a contract spec.
 * @param {import('@tevm/utils').Abi} abi
 * @param {import('@tevm/utils').Hex | undefined} bytecode
 */
const createDeployFn =
	(abi, bytecode) =>
	/** @param {...unknown} args */
	(...args) => {
		if (!bytecode) {
			throw new InvalidBytecodeError('Bytecode is required to generate deploy data', {
				docsPath: '/learn/contracts/',
			})
		}
		return {
			...(args.length > 0 ? { args } : {}),
			bytecode,
			abi,
		}
	}

/**
 * Internal builder that reuses already-parsed ABI partitions so `.withAddress()`
 * and `.withCode()` do not re-run `formatAbi()` or re-filter the ABI.
 * @param {ContractSpec} spec
 * @returns {unknown}
 */
const buildContract = (spec) => {
	const normalizedAddress = spec.address !== undefined ? getAddress(spec.address) : undefined
	const optionalArgs = {
		...(normalizedAddress !== undefined ? { address: normalizedAddress } : {}),
		...(spec.code !== undefined ? { code: spec.code } : {}),
		...(spec.bytecode !== undefined ? { bytecode: spec.bytecode } : {}),
		...(spec.deployedBytecode !== undefined ? { deployedBytecode: spec.deployedBytecode } : {}),
	}
	return {
		...optionalArgs,
		name: spec.name,
		abi: spec.abi,
		humanReadableAbi: spec.humanReadableAbi,
		events: eventsFactory({ events: spec.events, ...optionalArgs }),
		write: writeFactory({ methods: spec.methods, errors: spec.errors, ...optionalArgs }),
		read: readFactory({ methods: spec.methods, errors: spec.errors, ...optionalArgs }),
		/** @param {import('@tevm/utils').Hex} encodedBytecode */
		withCode: (encodedBytecode) => buildContract({ ...spec, code: encodedBytecode }),
		/** @param {import('@tevm/utils').Address} nextAddress */
		withAddress: (nextAddress) => buildContract({ ...spec, address: nextAddress }),
		deploy: createDeployFn(spec.abi, spec.bytecode),
	}
}

/**
 * Creates a Tevm Contract instance from a human-readable ABI or JSON ABI.
 * This function is the core of Tevm's contract interaction capabilities,
 * allowing for type-safe and easy-to-use contract interfaces.
 *
 * @function
 * @type {import('./CreateContractFn.js').CreateContractFn}
 * @throws {InvalidParamsError} If neither humanReadableAbi nor abi is provided.
 *
 * @example
 * ```typescript
 * import { createContract } from '@tevm/contract'
 *
 * const contract = createContract({
 *   name: 'ERC20',
 *   humanReadableAbi: [
 *     'function balanceOf(address account) view returns (uint256)',
 *     'function transfer(address to, uint256 amount) returns (bool)',
 *     'event Transfer(address indexed from, address indexed to, uint256 value)'
 *   ] as const,
 *   address: '0x6B175474E89094C44Da98b954EedeAC495271d0F'
 * })
 * ```
 *
 * @see {@link Contract} for the full API of the returned Contract instance.
 */
export const createContract = /** @type {import('./CreateContractFn.js').CreateContractFn} */ (
	/** @type {unknown} */ (
		/**
		 * @param {{
		 *   name?: string
		 *   humanReadableAbi?: ReadonlyArray<string>
		 *   abi?: import('@tevm/utils').Abi
		 *   address?: import('@tevm/utils').Address
		 *   deployedBytecode?: import('@tevm/utils').Hex
		 *   code?: import('@tevm/utils').Hex
		 *   bytecode?: import('@tevm/utils').Hex
		 * }} params
		 */
		({ name, humanReadableAbi: _humanReadableAbi, abi: _abi, address, deployedBytecode, code, bytecode }) => {
			let abi
			let humanReadableAbi
			if (_abi) {
				abi = _abi
				humanReadableAbi = formatAbi(_abi)
			} else if (_humanReadableAbi) {
				abi = parseAbi(_humanReadableAbi)
				humanReadableAbi = _humanReadableAbi
			} else {
				throw new InvalidParamsError('Must provide either humanReadableAbi or abi', {
					docsPath: '/learn/contracts/',
				})
			}

			return buildContract({
				name,
				abi,
				humanReadableAbi,
				methods: abi.filter((field) => field.type === 'function'),
				events: abi.filter((field) => field.type === 'event'),
				errors: abi.filter((field) => field.type === 'error'),
				address,
				code,
				bytecode,
				deployedBytecode,
			})
		}
	)
)
