[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / OpStackRpcPostExecTransaction

# Type Alias: OpStackRpcPostExecTransaction\<pending\>

> **OpStackRpcPostExecTransaction**\<`pending`\> = `Omit`\<`TransactionBase`\<`Quantity`, `Index`, `pending`\>, `"nonce"` \| `"r"` \| `"s"` \| `"to"` \| `"typeHex"` \| `"v"` \| `"yParity"`\> & `ExactPartial`\<`Pick`\<`TransactionBase`\<`Quantity`, `Index`, `pending`\>, `"nonce"` \| `"r"` \| `"s"` \| `"v"`\>\> & `object`

A post-exec transaction (type `0x7d`), as returned over JSON-RPC.

The sequencer appends at most one to a block, as its last transaction. It has
no signer, so `from` is the zero address and `gas` and `value` are zero. The
user transaction fields are left out, or reported as zero by some clients.

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-pending"></a> `pending` *extends* `boolean` | `boolean` |

## Type Declaration

### gasPrice?

> `optional` **gasPrice?**: `Quantity`

### to?

> `optional` **to?**: `null`

### type

> **type**: `"0x7d"`
