[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / BoundTevmContract

# Type Alias: BoundTevmContract

> **BoundTevmContract** = \<`TAbi`, `TName`\>(`params`) => `Promise`\<[`CallResult`](CallResult.md) & `object`\>

A contract action bound to a native client.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-__typetabi"></a> `TAbi` *extends* `Abi` |
| <a id="type-parameter-__typetname"></a> `TName` *extends* `ContractFunctionName`\<`TAbi`\> |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `params` | `Omit`\<[`CallParams`](CallParams.md), `"to"` \| `"data"`\> & `object` |

## Returns

`Promise`\<[`CallResult`](CallResult.md) & `object`\>
