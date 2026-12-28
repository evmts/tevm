[**@tevm/jsonrpc**](../README.md)

***

[@tevm/jsonrpc](../globals.md) / JsonRpcResponse

# Type Alias: JsonRpcResponse\<TMethod, TResult, TErrorCode\>

> **JsonRpcResponse**\<`TMethod`, `TResult`, `TErrorCode`\> = \{ `error?`: `never`; `id?`: `string` \| `number` \| `null`; `jsonrpc`: `"2.0"`; `method`: `TMethod`; `result`: `TResult`; \} \| \{ `error`: \{ `code`: `TErrorCode`; `data?`: `unknown`; `message`: `string`; \}; `id?`: `string` \| `number` \| `null`; `jsonrpc`: `"2.0"`; `method`: `TMethod`; `result?`: `never`; \}

A JSON-RPC 2.0 response envelope carrying either a typed `result` or a structured `error`.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tmethod"></a> `TMethod` *extends* `string` |
| <a id="type-parameter-tresult"></a> `TResult` |
| <a id="type-parameter-terrorcode"></a> `TErrorCode` *extends* `string` \| `number` |
