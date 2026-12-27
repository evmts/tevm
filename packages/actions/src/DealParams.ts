import type { JsonValue } from '@tevm/node'
import type { Address, Hex } from 'viem'

/** Set an account's native token balance. */
export type NativeDealParams = { address: Address; amount: bigint; erc20?: undefined }

/** Set an account's ERC-20 balance by writing the token's balance storage slot. */
export type Erc20DealParams = {
	/** ERC-20 token contract. */
	erc20: Address
	/** Holder whose `balanceOf` changes. */
	address: Address
	amount: bigint
	/**
	 * Exact hex storage key or numeric Solidity mapping base slot. Omit to discover the key.
	 * The balance must occupy the full word, even when the key is supplied.
	 */
	slot?: Hex | bigint | number
}

/** Set the native balance, or a token balance when `erc20` is supplied. */
export type DealParams = NativeDealParams | Erc20DealParams

/** Result of an ERC-20 deal, including the storage key that holds the holder's balance. */
export type Erc20DealResult = { address: Address; erc20: Address; amount: bigint; slot: Hex }

/** A deal action bound to a native or remote client. */
export type BoundTevmDeal = {
	(params: NativeDealParams): Promise<JsonValue>
	(params: Erc20DealParams): Promise<Erc20DealResult>
	(params: DealParams): Promise<JsonValue | Erc20DealResult>
}
