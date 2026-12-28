[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / ZkSyncTransactionSerializableEIP712

# Type Alias: ZkSyncTransactionSerializableEIP712\<quantity, index\>

> **ZkSyncTransactionSerializableEIP712**\<`quantity`, `index`\> = `Omit`\<`TransactionSerializableEIP1559`\<`quantity`, `index`\>, `"type"`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |

## Type Declaration

### customSignature?

> `optional` **customSignature?**: `Hex`

### factoryDeps?

> `optional` **factoryDeps?**: `Hex`[]

### from

> **from**: `Hex`

### gasPerPubdata?

> `optional` **gasPerPubdata?**: `bigint`

### paymaster?

> `optional` **paymaster?**: `Address`

### paymasterInput?

> `optional` **paymasterInput?**: `Hex`

### type?

> `optional` **type?**: `"eip712"`
