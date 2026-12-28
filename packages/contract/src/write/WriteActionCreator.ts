import type {
	AbiParametersToPrimitiveTypes,
	Address,
	ExtractAbiFunction,
	ExtractAbiFunctionNames,
	FormatAbi,
	Hex,
	ParseAbi,
} from '@tevm/utils'

/**
 * Utility type to get the value type of an object.
 * @template T - The object type.
 */
export type ValueOf<T> = T[keyof T]

/**
 * A mapping of payable and nonpayable contract methods to action creators.
 * This type provides a way to create type-safe write actions for contract methods.
 *
 * @template THumanReadableAbi - The human-readable ABI of the contract.
 * @template TAddress - The address of the contract (optional).
 * @template TCode - The runtime bytecode of the contract (optional).
 * @template TAddressArgs - Additional arguments for the address (derived from TAddress).
 *
 * @example
 * ```typescript
 * import { ERC20 } from '@tevm/contract'
 *
 * const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
 * const transfer = token.write.transfer('0x1111111111111111111111111111111111111111', 1000n)
 * ```
 */
export type WriteActionCreator<
	THumanReadableAbi extends readonly string[],
	TAddress extends Address | undefined,
	TCode extends Hex | undefined,
	// We have address and to so we support both tevm and viem with natively
	TAddressArgs = TAddress extends undefined ? {} : { address: TAddress; to: TAddress },
> = {
	// For each payable and nonpayable function in the abi, create an action creator
	[TFunctionName in ExtractAbiFunctionNames<ParseAbi<THumanReadableAbi>, 'payable' | 'nonpayable'>]: (<
		// Extract the names of the functions
		// Use generic args to maintain typesafety. This is adapted from viem
		TArgs extends AbiParametersToPrimitiveTypes<
			ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>['inputs']
		> &
			readonly unknown[] = AbiParametersToPrimitiveTypes<
			ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>['inputs']
		> &
			readonly unknown[],
	>(
		// Take the same args as the function
		...args: TArgs
	) => {
		functionName: TFunctionName
		humanReadableAbi: FormatAbi<
			[ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>]
		>
		abi: readonly [
			ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>,
			...(
				| ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>
				| Extract<ParseAbi<THumanReadableAbi>[number], { type: 'error' }>
			)[],
		]
	} & (TCode extends undefined ? {} : { code: TCode }) &
		(TArgs['length'] extends 0
			? {}
			: {
					args: TArgs
				}) &
		TAddressArgs) & {
		functionName: TFunctionName
		humanReadableAbi: FormatAbi<
			[ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>]
		>
		abi: readonly [ExtractAbiFunction<ParseAbi<THumanReadableAbi>, TFunctionName, 'payable' | 'nonpayable'>]
	} & (TCode extends undefined ? {} : { code: TCode }) &
		TAddressArgs
}
