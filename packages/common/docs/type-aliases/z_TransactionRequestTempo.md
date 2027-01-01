[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / z\_TransactionRequestTempo

# Type Alias: z\_TransactionRequestTempo\<quantity, index, type\>

> **z\_TransactionRequestTempo**\<`quantity`, `index`, `type`\> = `TransactionRequestBase`\<`quantity`, `index`, `type`\> & `ExactPartial`\<`FeeValuesEIP1559`\<`quantity`\>\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |
| <a id="type-parameter-type"></a> `type` | `"tempo"` |

## Type Declaration

### accessList?

> `optional` **accessList?**: `AccessList`

### accountSimulation?

> `optional` **accountSimulation?**: `AccountSimulation.Spec`

### calls?

> `optional` **calls?**: readonly [`TxEnvelopeTempoCall`](TxEnvelopeTempoCall.md)\<`quantity`, [`TempoAddress`](TempoAddress.md)\>[]

### capabilities?

> `optional` **capabilities?**: `ExtractCapabilities`\<`"fillTransaction"`, `"Request"`\>

### feePayer?

> `optional` **feePayer?**: `Account` \| `boolean` \| `string`

Fee-payer account, external relay URL, or sponsorship preference.

### feeToken?

> `optional` **feeToken?**: [`TempoAddress`](TempoAddress.md) \| `bigint`

### hash?

> `optional` **hash?**: `Hex.Hex`

Hash of a stored configurable account operation to approve. With an owner account as
`account` and no `owner`, the operation names the configurable account.

### keyAuthorization?

> `optional` **keyAuthorization?**: [`KeyAuthorizationSigned`](KeyAuthorizationSigned.md)\<`quantity`, `index`\>

### keyAuthorizationSimulation?

> `optional` **keyAuthorizationSimulation?**: `AccountSimulation.Spec`

Owner quorum to model, for gas estimation, in place of the signature of
`keyAuthorization` while its configurable account signer (TIP-1111) has
not reached its threshold. `signer` is the account that signs it.

### nonceKey?

> `optional` **nonceKey?**: `"expiring"` \| `quantity`

Nonce lane, or `'expiring'` for time-bounded transactions. `nonce` can distinguish otherwise identical expiring transactions.

### owner?

> `optional` **owner?**: `RootAccount`

### signatures?

> `optional` **signatures?**: readonly `SignatureEnvelope.Serialized`[]

### validAfter?

> `optional` **validAfter?**: `index`

### validBefore?

> `optional` **validBefore?**: `index`
