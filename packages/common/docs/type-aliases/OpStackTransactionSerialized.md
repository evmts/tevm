[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / OpStackTransactionSerialized

# Type Alias: OpStackTransactionSerialized\<type\>

> **OpStackTransactionSerialized**\<`type`\> = `type` *extends* `"deposit"` ? [`TransactionSerializedDeposit`](TransactionSerializedDeposit.md) : `type` *extends* `"postExec"` ? [`TransactionSerializedPostExec`](TransactionSerializedPostExec.md) : `TransactionSerialized`\<`type`\>

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-type"></a> `type` *extends* [`OpStackTransactionType`](OpStackTransactionType.md) | [`OpStackTransactionType`](OpStackTransactionType.md) |
