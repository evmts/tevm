[**@tevm/jsonrpc**](../README.md)

***

[@tevm/jsonrpc](../globals.md) / http

# Function: http()

> **http**\<`rpcSchema`, `raw`\>(`url?`, `config?`): `HttpTransport`\<`rpcSchema`, `raw`\>

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-rpcschema"></a> `rpcSchema` *extends* `RpcSchema` \| `undefined` | `undefined` |
| <a id="type-parameter-raw"></a> `raw` *extends* `boolean` | `false` |

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `url?` | `string` | URL of the JSON-RPC API. Defaults to the chain's public RPC URL. |
| `config?` | `HttpTransportConfig`\<`rpcSchema`, `raw`\> | - |

## Returns

`HttpTransport`\<`rpcSchema`, `raw`\>

## Description

Creates a HTTP transport that connects to a JSON-RPC API.
