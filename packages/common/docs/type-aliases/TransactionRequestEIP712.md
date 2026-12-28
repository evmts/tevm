[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / TransactionRequestEIP712

# Type Alias: TransactionRequestEIP712\<quantity, index, transactionType\>

> **TransactionRequestEIP712**\<`quantity`, `index`, `transactionType`\> = `TransactionRequestBase`\<`quantity`, `index`\> & `ExactPartial`\<`FeeValuesEIP1559`\<`quantity`\>\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |
| <a id="type-parameter-transactiontype"></a> `transactionType` | `"eip712"` |

## Type Declaration

### accessList?

> `optional` **accessList?**: `undefined`

### customSignature?

> `optional` **customSignature?**: `Hex`

### factoryDeps?

> `optional` **factoryDeps?**: `Hex`[]

### gasPerPubdata?

> `optional` **gasPerPubdata?**: `bigint`

### paymaster?

> `optional` **paymaster?**: `Address`

### paymasterInput?

> `optional` **paymasterInput?**: `Hex`

### type?

> `optional` **type?**: `transactionType`
