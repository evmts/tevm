[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / OpStackPostExecTransaction

# Type Alias: OpStackPostExecTransaction\<pending\>

> **OpStackPostExecTransaction**\<`pending`\> = `Omit`\<`TransactionBase`\<`bigint`, `number`, `pending`\>, `"nonce"` \| `"r"` \| `"s"` \| `"to"` \| `"v"` \| `"yParity"`\> & `ExactPartial`\<`Pick`\<`TransactionBase`\<`bigint`, `number`, `pending`\>, `"nonce"` \| `"r"` \| `"s"` \| `"v"` \| `"yParity"`\>\> & `object`

A post-exec transaction (type `0x7d`). Its `input` is the post-exec payload.

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-pending"></a> `pending` *extends* `boolean` | `boolean` |

## Type Declaration

### gasPrice?

> `optional` **gasPrice?**: `bigint`

### isSystemTx?

> `optional` **isSystemTx?**: `undefined`

### mint?

> `optional` **mint?**: `undefined`

### sourceHash?

> `optional` **sourceHash?**: `undefined`

### to

> **to**: `null`

### type

> **type**: `"postExec"`
