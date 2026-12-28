[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / ZkSyncTransactionRequestEIP712

# Type Alias: ZkSyncTransactionRequestEIP712\<quantity, index\>

> **ZkSyncTransactionRequestEIP712**\<`quantity`, `index`\> = `Omit`\<`TransactionRequestBase`\<`quantity`, `index`\>, `"type"`\> & `ExactPartial`\<`FeeValuesEIP1559`\> & `object` & (\{ `paymaster`: `Address`; `paymasterInput`: `Hex`; \} \| \{ `paymaster?`: `undefined`; `paymasterInput?`: `undefined`; \})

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

### gasPerPubdata?

> `optional` **gasPerPubdata?**: `bigint`

### type?

> `optional` **type?**: `"eip712"` \| `"priority"`
