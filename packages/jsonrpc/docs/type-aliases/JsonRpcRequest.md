[**@tevm/jsonrpc**](../README.md)

***

[@tevm/jsonrpc](../globals.md) / JsonRpcRequest

# Type Alias: JsonRpcRequest\<TMethod, TParams\>

> **JsonRpcRequest**\<`TMethod`, `TParams`\> = `object` & (`TParams` *extends* readonly \[\] ? `object` : `object`)

Helper type for creating JSON-RPC request types

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tmethod"></a> `TMethod` *extends* `string` |
| <a id="type-parameter-tparams"></a> `TParams` |

## Type Declaration

### id?

> `readonly` `optional` **id?**: `string` \| `number` \| `null`

### jsonrpc

> `readonly` **jsonrpc**: `"2.0"`

### method

> `readonly` **method**: `TMethod`
