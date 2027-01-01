[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / TransactionCIP64

# Type Alias: TransactionCIP64\<isPending\>

> **TransactionCIP64**\<`isPending`\> = `TransactionBase`\<`bigint`, `number`, `isPending`\> & `FeeValuesEIP1559` & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-ispending"></a> `isPending` *extends* `boolean` | `boolean` |

## Type Declaration

### accessList

> **accessList**: `AccessList`

### chainId

> **chainId**: `number`

### feeCurrency

> **feeCurrency**: `Address` \| `null`

### type

> **type**: `"cip64"`
