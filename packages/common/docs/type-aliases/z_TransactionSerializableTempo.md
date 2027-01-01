[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / z\_TransactionSerializableTempo

# Type Alias: z\_TransactionSerializableTempo\<quantity, index\>

> **z\_TransactionSerializableTempo**\<`quantity`, `index`\> = `TransactionSerializableBase`\<`quantity`, `index`\> & `ExactPartial`\<`FeeValuesEIP1559`\<`quantity`\>\> & `object` & (\{ `accountSimulation?`: `AccountSimulation.Spec`; `from`: `Address`; `signatures?`: readonly `SignatureEnvelope.Serialized`[]; \} \| \{ `accountSimulation?`: `undefined`; `from?`: `Address`; `signatures?`: readonly `SignatureEnvelope.Serialized`[]; \} \| \{ `accountSimulation?`: `AccountSimulation.Spec`; `from?`: `Address`; `signatures?`: `undefined`; \})

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |

## Type Declaration

### accessList?

> `optional` **accessList?**: `AccessList`

### calls

> **calls**: readonly [`TxEnvelopeTempoCall`](TxEnvelopeTempoCall.md)\<`quantity`\>[]

### chainId

> **chainId**: `number`

### feePayerSignature?

> `optional` **feePayerSignature?**: `viem_Signature` \| `null`

### feeToken?

> `optional` **feeToken?**: `Address` \| `bigint`

### keyAuthorization?

> `optional` **keyAuthorization?**: [`KeyAuthorizationSigned`](KeyAuthorizationSigned.md)\<`quantity`, `index`\>

### keyAuthorizationSimulation?

> `optional` **keyAuthorizationSimulation?**: `AccountSimulation.Spec`

### nonceKey?

> `optional` **nonceKey?**: `quantity`

### owner?

> `optional` **owner?**: `RootAccount`

### signature?

> `optional` **signature?**: [`SignatureEnvelope`](SignatureEnvelope.md)\<`quantity`, `index`\>

### type?

> `optional` **type?**: `"tempo"`

### validAfter?

> `optional` **validAfter?**: `index`

### validBefore?

> `optional` **validBefore?**: `index`
