[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / z\_TransactionReceipt

# Type Alias: z\_TransactionReceipt\<quantity, index, status, type, operation\>

> **z\_TransactionReceipt**\<`quantity`, `index`, `status`, `type`, `operation`\> = `viem_TransactionReceipt`\<`quantity`, `index`, `status`, `type`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |
| <a id="type-parameter-status"></a> `status` | `"success"` \| `"reverted"` \| `"pending"` |
| <a id="type-parameter-type"></a> `type` | [`z_TransactionType`](z_TransactionType.md) |
| <a id="type-parameter-operation"></a> `operation` | `AccountOperation.TransactionOperation` |

## Type Declaration

### feePayer?

> `optional` **feePayer?**: `Address`

### feeToken?

> `optional` **feeToken?**: `Address`

### operation?

> `optional` **operation?**: `operation`
