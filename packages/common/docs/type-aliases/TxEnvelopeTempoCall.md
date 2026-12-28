[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / TxEnvelopeTempoCall

# Type Alias: TxEnvelopeTempoCall\<bigintType, addressType\>

> **TxEnvelopeTempoCall**\<`bigintType`, `addressType`\> = `object`

Represents a single call within a Tempo transaction.

Tempo transactions support batching multiple calls for atomic execution.

[Batch Calls](https://docs.tempo.xyz/protocol/transactions#batch-calls)

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-biginttype"></a> `bigintType` | `bigint` |
| <a id="type-parameter-addresstype"></a> `addressType` | `Address.Address` |

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="data"></a> `data?` | `Hex.Hex` | Call data. |
| <a id="to"></a> `to?` | `addressType` | The target address or contract creation. |
| <a id="value"></a> `value?` | `bigintType` | Value to send (in wei). |
