import type { DealParams, DeployParams, Erc20DealResult, RpcClient, SimulateResult } from '@tevm/actions'
import { tevmContract } from '@tevm/actions'
import type { MemoryClient } from './MemoryClient.js'

type Expect<T extends true> = T
type Not<T extends boolean> = T extends true ? false : true
type IsAssignable<A, B> = [A] extends [B] ? true : false

// Compile-only regression: ABI names, arguments and decoded results survive
// both the standalone action and the native viem extension.
async function assertContractTypes(client: MemoryClient, rpc: RpcClient, dealParams: DealParams) {
	const abi = [
		{
			type: 'function',
			name: 'double',
			stateMutability: 'pure',
			inputs: [{ name: 'value', type: 'uint256' }],
			outputs: [{ name: 'result', type: 'uint256' }],
		},
	] as const
	const address = '0x0000000000000000000000000000000000000123' as const
	const bound = await client.tevmContract({ abi, address, functionName: 'double', args: [21n] })
	const direct = await tevmContract(rpc, { abi, address, functionName: 'double', args: [21n] })
	const result: bigint | undefined = bound.data
	const directResult: bigint | undefined = direct.data
	const erc20Deal: Erc20DealResult = await client.tevmDeal({ erc20: address, address, amount: 1n })
	await client.tevmDeal({ address, amount: 1n })
	await client.tevmDeal(dealParams)
	const sim: SimulateResult = await client.tevmSimulate({ calls: [{ to: address, data: '0x' }] })
	// Decoded uint256 values are not assignable to string.
	const _notString: Expect<Not<IsAssignable<typeof bound.data, string>>> = true
	// Only declared ABI functions are callable.
	type BoundDoubleParams = Parameters<typeof client.tevmContract<typeof abi, 'double'>>[0]
	const _noMissingFn: Expect<Not<IsAssignable<'missing', BoundDoubleParams['functionName']>>> = true
	// uint256 arguments require bigint, not string.
	type DirectDoubleParams = Parameters<typeof tevmContract<typeof abi, 'double'>>[1]
	const _requireBigint: Expect<Not<IsAssignable<['21'], DirectDoubleParams['args']>>> = true
	// Native wire values must already be JSON-safe.
	const _jsonSafeWire: Expect<
		Not<
			IsAssignable<{ method: 'anvil_setBalance'; params: [typeof address, bigint] }, Parameters<typeof rpc.request>[0]>
		>
	> = true
	return [result, directResult, erc20Deal, sim, _notString, _noMissingFn, _requireBigint, _jsonSafeWire]
}
void assertContractTypes

type NativeRequest = Parameters<MemoryClient['transport']['tevm']['request']>[0]
/** The chain is absent until the caller names one, so reading it requires a check. */
type ChainIsOptional = Expect<IsAssignable<undefined, MemoryClient['chain']>>
/** Native requests accept `as const` tuples and named parameters. */
type ReadonlyParams = Expect<IsAssignable<{ method: string; params: readonly ['0x1', false] }, NativeRequest>>
type NamedParams = Expect<IsAssignable<{ method: string; params: { readonly block: '0x1' } }, NativeRequest>>
/** A deployment runs its init code, so it takes no runtime code override. */
type DeployTakesNoCode = Expect<Not<IsAssignable<'code', keyof DeployParams>>>
export type NativeClientTypeChecks = [ChainIsOptional, ReadonlyParams, NamedParams, DeployTakesNoCode]
