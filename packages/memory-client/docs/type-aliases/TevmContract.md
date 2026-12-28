[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / TevmContract

# Type Alias: TevmContract

> **TevmContract** = \<`TAbi`, `TName`\>(`client`, `params`) => `Promise`\<[`CallResult`](CallResult.md) & `object`\>

ABI-aware contract call preserving the function's return type.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-__typetabi"></a> `TAbi` *extends* `Abi` |
| <a id="type-parameter-__typetname"></a> `TName` *extends* `ContractFunctionName`\<`TAbi`\> |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `client` | [`RpcClient`](RpcClient.md) |
| `params` | `Omit`\<[`CallParams`](CallParams.md), `"to"` \| `"data"`\> & `object` |

## Returns

`Promise`\<[`CallResult`](CallResult.md) & `object`\>
