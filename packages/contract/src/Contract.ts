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
 * import { createContract } from 'tevm/contract'
 *
 * const MyContract = createContract({
 *   name: 'MyToken',
 *   humanReadableAbi: [
 *     'function balanceOf(address account) view returns (uint256)',
 *     'function transfer(address to, uint256 amount) returns (bool)',
 *     'event Transfer(address indexed from, address indexed to, uint256 value)'
 *   ],
 *   address: '0x1234567890123456789012345678901234567890'
 * })
 *
 * // Read contract state
 * const balanceAction = MyContract.read.balanceOf('0xabcdef...')
 * const balance = await tevm.contract(balanceAction)
 *
 * // Write to contract
 * const transferAction = MyContract.write.transfer('0xfedcba...', 1000n)
 * const result = await tevm.contract(transferAction)
 *
 * // Create event filter
 * const transferFilter = MyContract.events.Transfer({ fromBlock: 'latest' })
 * const logs = await tevm.eth.getLogs(transferFilter)
 * ```
 *
 * @example
 * Using with other libraries:
 * ```typescript
 * import { createPublicClient, http } from 'viem'
 * import { mainnet } from 'viem/chains'
 *
 * const client = createPublicClient({
 *   chain: mainnet,
 *   transport: http()
 * })
 *
 * const balance = await client.readContract(
 *   MyContract.read.balanceOf('0xabcdef...')
 * )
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
	 * Use the `withAddress` method to set or change the address.
	 */
	address: TAddress

	/**
	 * The JSON ABI of the contract.
	 * @example
	 * ```typescript
	 * console.log(MyContract.abi)
	 * // [{name: 'balanceOf', inputs: [...], outputs: [...], ...}]
	 * ```
	 */
	abi: JsonAbi<TAbi>

	/**
	 * The runtime bytecode of the contract, encoded with constructor arguments.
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
	 * console.log(MyContract.humanReadableAbi)
	 * // ['function balanceOf(address): uint256', ...]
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
	 * const transferFilter = MyContract.events.Transfer({ from: '0x1234...' })
	 * const logs = await tevm.eth.getLogs(transferFilter)
	 * ```
	 */
	events: EventActionCreator<TAbi, TBytecode, TDeployedBytecode, TAddress>

	/**
	 * Action creators for contract view and pure functions.
	 * @example
	 * ```typescript
	 * const balanceAction = MyContract.read.balanceOf('0x1234...')
	 * const balance = await tevm.contract(balanceAction)
	 * ```
	 */
	read: ReadActionCreator<HumanReadableAbi<TAbi>, TAddress, TCode>

	/**
	 * Action creators for contract payable and nonpayable functions.
	 * @example
	 * ```typescript
	 * const transferAction = MyContract.write.transfer('0x5678...', 1000n)
	 * const result = await tevm.contract(transferAction)
	 * ```
	 */
	write: WriteActionCreator<HumanReadableAbi<TAbi>, TAddress, TCode>

	/**
	 * Action creator for deploying the contract.
	 * @example
	 * ```typescript
	 * const deployAction = MyContract.deploy('Constructor', 'Args')
	 * const deployedContract = await tevm.contract(deployAction)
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
	 * const MyContractWithAddress = MyContract.withAddress('0x1234...')
	 * ```
	 */
	withAddress: <TNewAddress extends Address>(
		address: TNewAddress,
	) => Contract<TName, TAbi, TNewAddress, TBytecode, TDeployedBytecode, TCode>

	/**
	 * Updates the bytecode of the contract.
	 * Returns a new contract instance with the updated code.
	 * @param {Hex} encodedBytecode - The encoded bytecode of the contract
	 * @returns {Contract} A new contract instance with updated code
	 * @example
	 * ```typescript
	 * import { createPublicClient, http } from 'viem'
	 * import { mainnet } from 'viem/chains'
	 *
	 * const client = createPublicClient({
	 *   chain: mainnet,
	 *   transport: http()
	 * })
	 *
	 * const ADDRESS = '0x6B175474E89094C44Da98b954EedeAC495271d0F'
	 * const UpdatedContract = Contract.withCode('0x60806040...')
	 * const {data, abi, code, args} = UpdatedContract.read.balanceOf('0x1234567890123456789012345678901234567890')
	 * const balance = await client.call({
	 *   to: ADDRESS,
	 *   data,
	 *   abi,
	 *   code,
	 *   args
	 * })
	 * ```
	 */
	withCode: (encodedBytecode: Hex) => Contract<TName, TAbi, TAddress, TBytecode, TDeployedBytecode, Hex>
}
