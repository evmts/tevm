[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / z\_TransactionTempo

# Type Alias: z\_TransactionTempo\<quantity, index, isPending, type\>

> **z\_TransactionTempo**\<`quantity`, `index`, `isPending`, `type`\> = [`PartialBy`](PartialBy.md)\<`Omit`\<`TransactionBase`\<`quantity`, `index`, `isPending`\>, `"input"` \| `"nonce"` \| `"value"` \| `"to"`\>, `"r"` \| `"s"` \| `"v"` \| `"yParity"`\> & `object` & `Omit`\<`FeeValuesEIP1559`\<`quantity`\>, `"gasPrice"`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |
| <a id="type-parameter-ispending"></a> `isPending` *extends* `boolean` | `boolean` |
| <a id="type-parameter-type"></a> `type` | `"tempo"` |

## Type Declaration

### accessList

> **accessList**: `AccessList`

### authorizationList?

> `optional` **authorizationList?**: `AuthorizationTempo.ListSigned`\<`quantity`, `index`\>

### calls

> **calls**: readonly [`TxEnvelopeTempoCall`](TxEnvelopeTempoCall.md)\<`quantity`\>[]

### chainId

> **chainId**: `index`

### feePayerSignature?

> `optional` **feePayerSignature?**: `viem_Signature`

### feeToken?

> `optional` **feeToken?**: `Address`

### keyAuthorization?

> `optional` **keyAuthorization?**: [`KeyAuthorizationSigned`](KeyAuthorizationSigned.md)\<`quantity`, `index`\> \| `null`

### nonce

> **nonce**: `quantity`

Sequence number, or for expiring nonce transactions (TIP-1106) an opaque `uint64` discriminator, often above `Number.MAX_SAFE_INTEGER`.

### nonceKey?

> `optional` **nonceKey?**: `quantity`

### operation?

> `optional` **operation?**: `AccountOperation.TransactionOperation`

### signature

> **signature**: [`SignatureEnvelope`](SignatureEnvelope.md)

### type

> **type**: `type`

### validAfter?

> `optional` **validAfter?**: `index`

### validBefore?

> `optional` **validBefore?**: `index`

### gasPrice?

> `optional` **gasPrice?**: `quantity`

Effective gas price the transaction paid, once included.
