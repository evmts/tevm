import type { Abi, Address, FormatAbi, Hex } from '@tevm/utils'
import type { Contract } from './Contract.js'
import type { CreateContractParams } from './CreateContractParams.js'

/**
 * Type of `createContract` factory function.
 * Creates a tevm Contract instance from a human readable ABI or JSON ABI.
 *
 * @typeParam TName - The name of the contract
 * @typeParam TAbi - The ABI type (either string[] for human readable or Abi for JSON)
 * @typeParam TAddress - The contract address type (optional)
 * @typeParam TBytecode - The contract bytecode type (optional)
 * @typeParam TDeployedBytecode - The deployed bytecode type (optional)
 * @typeParam TCode - The encoded creation bytecode type (optional)
 *
 * @example
 * Using a human-readable ABI:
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
 * ```
 *
 * @example
 * Using a JSON ABI:
 * ```typescript
 * import { createContract } from '@tevm/contract'
 *
 * const jsonAbi = [
 *   {
 *     type: 'function',
 *     name: 'balanceOf',
 *     inputs: [{ name: 'account', type: 'address' }],
 *     outputs: [{ type: 'uint256' }],
 *     stateMutability: 'view',
 *   },
 *   {
 *     type: 'function',
 *     name: 'transfer',
 *     inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }],
 *     outputs: [{ type: 'bool' }],
 *     stateMutability: 'nonpayable',
 *   },
 *   {
 *     type: 'event',
 *     name: 'Transfer',
 *     inputs: [
 *       { name: 'from', type: 'address', indexed: true },
 *       { name: 'to', type: 'address', indexed: true },
 *       { name: 'value', type: 'uint256', indexed: false },
 *     ],
 *   },
 * ] as const
 * const token = createContract({ name: 'Token', abi: jsonAbi })
 * const account = '0x1111111111111111111111111111111111111111'
 * const balance = token.read.balanceOf(account)
 * const transfer = token.write.transfer(account, 1000n)
 * const filter = token.events.Transfer({ args: { from: account } })
 * ```
 */
export type CreateContractFn = <
	TName extends string,
	TAbi extends readonly string[] | Abi,
	TAddress extends undefined | Address = undefined,
	// Bytecode is the contract bytecode with constructor
	TBytecode extends undefined | Hex = undefined,
	// DeployedBytecode is the raw bytecode without constructor
	TDeployedBytecode extends undefined | Hex = undefined,
	// Code is Bytecode encoded with constructor arguments
	TCode extends undefined | Hex = undefined,
	THumanReadableAbi extends readonly string[] = TAbi extends readonly string[]
		? TAbi
		: TAbi extends Abi
			? FormatAbi<TAbi>
			: never,
>({
	name,
	humanReadableAbi,
	bytecode,
	deployedBytecode,
	code,
}: CreateContractParams<TName, TAbi, TAddress, TBytecode, TDeployedBytecode, TCode>) => Contract<
	TName,
	Extract<TAbi[number], { type: 'event'; anonymous: true }> extends never ? THumanReadableAbi : TAbi,
	TAddress,
	TBytecode,
	TDeployedBytecode,
	TCode
>
