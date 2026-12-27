[**@tevm/jsonrpc**](../README.md)

***

[@tevm/jsonrpc](../globals.md) / JsonRpcProcedure

# Type Alias: JsonRpcProcedure\<TMethod, TParams, TResult, TErrorCode\>

> **JsonRpcProcedure**\<`TMethod`, `TParams`, `TResult`, `TErrorCode`\> = (`request`) => `Promise`\<[`JsonRpcResponse`](JsonRpcResponse.md)\<`TMethod`, `TResult`, `TErrorCode`\>\>

A typed JSON-RPC 2.0 procedure mapping one request to its response envelope.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tmethod"></a> `TMethod` *extends* `string` |
| <a id="type-parameter-tparams"></a> `TParams` |
| <a id="type-parameter-tresult"></a> `TResult` |
| <a id="type-parameter-terrorcode"></a> `TErrorCode` *extends* `string` \| `number` |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `request` | [`JsonRpcRequest`](JsonRpcRequest.md)\<`TMethod`, `TParams`\> |

## Returns

`Promise`\<[`JsonRpcResponse`](JsonRpcResponse.md)\<`TMethod`, `TResult`, `TErrorCode`\>\>
