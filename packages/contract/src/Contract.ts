import type { Abi, Address, EncodeDeployDataParameters, FormatAbi, Hex, ParseAbi } from '@tevm/utils'
import type { EventActionCreator } from './event/EventActionCreator.js'
import type { ReadActionCreator } from './read/ReadActionCreator.js'
import type { WriteActionCreator } from './write/WriteActionCreator.js'

type HumanReadableAbi<TAbi extends Abi | readonly string[]> = TAbi extends readonly string[] ? TAbi : FormatAbi<TAbi>
type JsonAbi<TAbi extends Abi | readonly string[]> = TAbi extends readonly string[] ? ParseAbi<TAbi> : TAbi

/**
 * Represents a specific contract with its ABI and optional bytecode.
 * Contracts provide type-safe interfaces for interacting with smart contracts,
 * including read and write methods, event filtering, and deployment.
 *
 * @template TName - The name of the contract
 * @template TAbi - The JSON or human-readable ABI of the contract
 * @template TAddress - The address of the contract (optional)
 * @template TBytecode - The creation bytecode of the contract (optional)
 * @template TDeployedBytecode - The deployed bytecode of the contract (optional)
 * @template TCode - The runtime bytecode of the contract (optional)
 *
 * @example
 * Creating and using a Contract instance:
 * ```typescript
 * import { createContract } from '@tevm/contract'
 *
 * const token = createContract({
 *   name: 'Token',
 *   humanReadableAbi: [
 *     'function balanceOf(address account) view returns (uint256)',
 *     'function transfer(address to, uint256 amount) returns (bool)',
 *     'event Transfer(address indexed from, address indexed to, uint256 value)',
 *   ] as const,
 *   address: '0x2222222222222222222222222222222222222222',
 * })
 *
 * const account = '0x1111111111111111111111111111111111111111'
 * const balance = token.read.balanceOf(account)
 * const transfer = token.write.transfer(account, 1000n)
 * const filter = token.events.Transfer({ args: { from: account } })
 * ```
 *
 * @example
 * Encode a call to a deployed contract with viem:
 * ```typescript
 * import { ERC20 } from '@tevm/contract'
 * import { encodeFunctionData } from 'viem'
 *
 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
 * const action = token.read.balanceOf('0x1111111111111111111111111111111111111111')
 * const request = { to: action.to, data: encodeFunctionData(action) }
 * ```
 */
export type Contract<
	TName extends string,
	TAbi extends Abi | readonly string[],
	TAddress extends undefined | Address = undefined,
	TBytecode extends undefined | Hex = undefined,
	TDeployedBytecode extends undefined | Hex = undefined,
	TCode extends undefined | Hex = undefined,
> = {
	/**
	 * The configured address of the contract. If not set, it will be undefined.
	 * Use `withAddress` to set or change it. The runtime value is checksummed,
	 * so its casing may differ from the supplied address literal.
	 */
	address: TAddress

	/**
	 * The JSON ABI of the contract.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const abi = ERC20.abi
	 * ```
	 */
	abi: JsonAbi<TAbi>

	/**
	 * The creation bytecode encoded with constructor arguments for a deployless call.
	 */
	code: TCode

	/**
	 * The creation bytecode of the contract.
	 */
	bytecode: TBytecode

	/**
	 * The deployed bytecode of the contract.
	 */
	deployedBytecode: TDeployedBytecode

	/**
	 * The human-readable ABI of the contract.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const signatures = ERC20.humanReadableAbi
	 * ```
	 */
	humanReadableAbi: HumanReadableAbi<TAbi>

	/**
	 * The name of the contract. If imported, this will match the name of the contract import.
	 */
	name?: TName

	/**
	 * Action creators for events. Used to create event filters in a type-safe way.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
	 * const filter = token.events.Transfer({ args: { from: '0x1111111111111111111111111111111111111111' } })
	 * ```
	 */
	events: EventActionCreator<TAbi, TBytecode, TDeployedBytecode, TAddress>

	/**
	 * Action creators for contract view and pure functions.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
	 * const balance = token.read.balanceOf('0x1111111111111111111111111111111111111111')
	 * ```
	 */
	read: ReadActionCreator<HumanReadableAbi<TAbi>, TAddress, TCode>

	/**
	 * Action creators for contract payable and nonpayable functions.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
	 * const transfer = token.write.transfer('0x1111111111111111111111111111111111111111', 1000n)
	 * ```
	 */
	write: WriteActionCreator<HumanReadableAbi<TAbi>, TAddress, TCode>

	/**
	 * Action creator for deploying the contract.
	 * @example
	 * ```typescript
	 * import { SimpleContract } from '@tevm/contract'
	 *
	 * const deployment = SimpleContract.deploy(42n)
	 * ```
	 */
	deploy: (
		...args: EncodeDeployDataParameters<JsonAbi<TAbi>> extends { args: infer TArgs }
			? TArgs extends ReadonlyArray<unknown>
				? TArgs
				: []
			: []
	) => EncodeDeployDataParameters<JsonAbi<TAbi>>

	/**
	 * Adds an address to the contract. All action creators will include
	 * the address property if added. This method returns a new contract;
	 * it does not modify the existing contract.
	 * @example
	 * ```typescript
	 * import { ERC20 } from '@tevm/contract'
	 *
	 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
	 * ```
	 */
	withAddress: <TNewAddress extends Address>(
		address: TNewAddress,
	) => Contract<TName, TAbi, TNewAddress, TBytecode, TDeployedBytecode, TCode>

	/**
	 * Returns a new contract with encoded creation bytecode for deployless calls.
	 * Start with an unbound contract. A viem call cannot combine `code` and `to`.
	 * Pass the request below to a viem public client's `call` method.
	 * @param {Hex} encodedBytecode - The encoded bytecode of the contract
	 * @returns {Contract} A new contract instance with updated code
	 * @example
	 * ```typescript
	 * import { SimpleContract } from '@tevm/contract'
	 * import { encodeDeployData, encodeFunctionData } from 'viem'
	 *
	 * const code = encodeDeployData(SimpleContract.deploy(42n))
	 * const action = SimpleContract.withCode(code).read.get()
	 * const request = { code: action.code, data: encodeFunctionData(action) }
	 * ```
	 */
	withCode: (encodedBytecode: Hex) => Contract<TName, TAbi, TAddress, TBytecode, TDeployedBytecode, Hex>
}
