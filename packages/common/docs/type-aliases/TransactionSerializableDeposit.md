[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / TransactionSerializableDeposit

# Type Alias: TransactionSerializableDeposit\<quantity, index\>

> **TransactionSerializableDeposit**\<`quantity`, `index`\> = `Omit`\<`TransactionSerializableBase`\<`quantity`, `index`\>, `"nonce"` \| `"r"` \| `"s"` \| `"v"`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |

## Type Declaration

### from

> **from**: `Hex`

### isSystemTx?

> `optional` **isSystemTx?**: `boolean`

### mint?

> `optional` **mint?**: `bigint`

### sourceHash

> **sourceHash**: `Hex`

### type

> **type**: `"deposit"`
