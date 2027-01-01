[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / TransactionSerializablePostExec

# Type Alias: TransactionSerializablePostExec

> **TransactionSerializablePostExec** = `object`

A post-exec transaction (type `0x7d`) to serialize. It has no signature.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="data"></a> `data` | `Hex` | The post-exec payload: the RLP list that follows the `0x7d` type byte. |
| <a id="type"></a> `type` | `"postExec"` | The transaction type. |
