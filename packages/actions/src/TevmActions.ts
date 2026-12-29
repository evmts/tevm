import type { EngineRequest, JsonValue } from '@tevm/node'
import type { Abi, Address, ContractFunctionArgs, ContractFunctionName, ContractFunctionReturnType, Hex } from 'viem'

/** Minimal client interface for tree-shakeable native RPC actions. */
export type RpcClient = { request: (request: EngineRequest) => Promise<JsonValue> }
/** Native call parameters. State overrides use the standard eth_call wire shape. */
export type CallParams = {
	to?: Address
	from?: Address
	data?: Hex
	value?: bigint
	gas?: bigint
	gasPrice?: bigint
	maxFeePerGas?: bigint
	maxPriorityFeePerGas?: bigint
	nonce?: bigint
	blockTag?: string
	/** Runtime bytecode to simulate at the destination. Addressless simulations use the zero address. */
	code?: Hex
	stateOverride?: Record<string, JsonValue>
	addToMempool?: boolean
	/** Require a mined, successful receipt. A pending or reverted transaction throws with its hash. */
	addToBlockchain?: boolean
}
/**
 * Simulation output or the hash of a submitted transaction. `tevmCall` leaves `rawData` as `0x` for a submitted
 * transaction, whatever it returned. `tevmContract` reads the output of a mined transaction.
 */
export type CallResult = { rawData: Hex; txHash?: Hex; receipt?: JsonValue }
/** Account fields to update in native state. Unspecified fields are preserved. */
export type SetAccountParams = {
	address: Address
	balance?: bigint
	nonce?: bigint
	deployedBytecode?: Hex
	/** Hex storage slots and values of up to 32 bytes, left-padded to EVM words on the wire. */
	storage?: Record<Hex, Hex>
}
export type GetAccountParams = { address: Address }
export type GetAccountResult = {
	address: Address
	balance: bigint
	nonce: bigint
	/** Complete hex bytes, or `0x` for an account without code. */
	deployedBytecode: Hex
	/** Hex slots and values up to 32 bytes, preserved as returned by the backend. */
	storage: Record<Hex, Hex>
}
export type MineParams = { blocks?: number; interval?: number }
export type DeployParams = Omit<CallParams, 'to' | 'data' | 'code'> & {
	abi?: Abi
	bytecode: Hex
	args?: readonly unknown[]
}
/** ABI-aware contract call preserving the function's return type. */
export type TevmContract = <const TAbi extends Abi, TName extends ContractFunctionName<TAbi>>(
	client: RpcClient,
	params: Omit<CallParams, 'to' | 'data'> & {
		abi: TAbi
		functionName: TName
		args?: ContractFunctionArgs<TAbi, 'pure' | 'view' | 'nonpayable' | 'payable', TName>
		to?: Address
		address?: Address
	},
) => Promise<
	CallResult & { data?: ContractFunctionReturnType<TAbi, 'pure' | 'view' | 'nonpayable' | 'payable', TName> }
>
