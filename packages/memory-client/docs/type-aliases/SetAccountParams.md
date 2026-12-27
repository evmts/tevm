[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / SetAccountParams

# Type Alias: SetAccountParams

> **SetAccountParams** = `object`

Account fields to update in native state. Unspecified fields are preserved.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="address"></a> `address` | `Address` | - |
| <a id="balance"></a> `balance?` | `bigint` | - |
| <a id="deployedbytecode"></a> `deployedBytecode?` | `Hex` | - |
| <a id="nonce"></a> `nonce?` | `bigint` | - |
| <a id="storage"></a> `storage?` | `Record`\<`Hex`, `Hex`\> | Hex storage slots and values of up to 32 bytes, left-padded to EVM words on the wire. |
