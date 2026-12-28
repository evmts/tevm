[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / OpStackRpcDepositTransaction

# Type Alias: OpStackRpcDepositTransaction\<pending\>

> **OpStackRpcDepositTransaction**\<`pending`\> = `Omit`\<`TransactionBase`\<`Quantity`, `Index`, `pending`\>, `"typeHex"`\> & `FeeValuesEIP1559`\<`Quantity`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-pending"></a> `pending` *extends* `boolean` | `boolean` |

## Type Declaration

### isSystemTx?

> `optional` **isSystemTx?**: `boolean`

### mint?

> `optional` **mint?**: `Hex`

### sourceHash

> **sourceHash**: `Hex`

### type

> **type**: `"0x7e"`
