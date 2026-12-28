[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / AssetChange

# Type Alias: AssetChange

> **AssetChange** = `object`

Asset movement from a transfer log or native call value.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="amount"></a> `amount?` | `bigint` | - |
| <a id="from"></a> `from` | `Address` | - |
| <a id="to"></a> `to` | `Address` | - |
| <a id="token"></a> `token?` | `Address` | Token contract; absent for native value. |
| <a id="tokenid"></a> `tokenId?` | `bigint` | - |
| <a id="type"></a> `type` | `"native"` \| `"erc20"` \| `"erc721"` | - |
