[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / tevmContract

# Function: tevmContract()

> **tevmContract**\<`TAbi`, `TName`\>(`client`, `params`): `Promise`\<[`CallResult`](../type-aliases/CallResult.md) & `object`\>

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tabi"></a> `TAbi` *extends* `Abi` |
| <a id="type-parameter-tname"></a> `TName` *extends* `string` |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `client` | [`RpcClient`](../type-aliases/RpcClient.md) |
| `params` | `Omit`\<[`CallParams`](../type-aliases/CallParams.md), `"to"` \| `"data"`\> & `object` |

## Returns

`Promise`\<[`CallResult`](../type-aliases/CallResult.md) & `object`\>
