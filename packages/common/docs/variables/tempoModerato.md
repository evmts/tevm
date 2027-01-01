[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / tempoModerato

# Variable: tempoModerato

> `const` **tempoModerato**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.name

> `readonly` **name**: `"Tempo Explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://explore.testnet.tempo.xyz"`

### blockTime

> **blockTime**: `1000`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.earnFactory

> `readonly` **earnFactory**: `object`

##### Type Declaration

#### contracts.earnFactory.address

> `readonly` **address**: `"0x1de6B233984583F4d936ae4265f3b60282b70cc6"`

#### contracts.erc4626EngineFactory

> `readonly` **erc4626EngineFactory**: `object`

##### Type Declaration

#### contracts.erc4626EngineFactory.address

> `readonly` **address**: `"0x0d57c10249eb3a92b7d81bBA6221F80F2865448A"`

#### contracts.multicall3

> `readonly` **multicall3**: `object`

##### Type Declaration

#### contracts.multicall3.address

> `readonly` **address**: `"0xcA11bde05977b3631167028862bE2a173976CA11"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `0`

### custom?

> `optional` **custom?**: `Record`\<`string`, `unknown`\>

### ensTlds?

> `optional` **ensTlds?**: readonly `string`[]

### experimental\_preconfirmationTime?

> `optional` **experimental\_preconfirmationTime?**: `number`

### extend

> **extend**: \<`extended_1`\>(`extended`) => [`Assign`](../type-aliases/Assign.md)

#### Type Parameters

| Type Parameter |
| ------ |
| `extended_1` *extends* `object` |

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `extended` | `extended_1` |

#### Returns

[`Assign`](../type-aliases/Assign.md)

### extendSchema

> **extendSchema**: `object`

#### Type Declaration

#### extendSchema.feeToken?

> `optional` **feeToken?**: [`TokenIdOrAddress`](../type-aliases/TokenIdOrAddress.md)

#### extendSchema.hardfork?

> `optional` **hardfork?**: `Hardfork`

### fees?

> `optional` **fees?**: `ChainFees`

### formatters

> **formatters**: `object`

#### Type Declaration

#### formatters.block

> `readonly` **block**: `object`

##### Type Declaration

#### formatters.block.format

> `readonly` **format**: (`block`) => `Block`

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `block` | `RpcBlock` |

##### Returns

`Block`

#### formatters.block.type

> `readonly` **type**: `"block"`

#### formatters.transaction

> `readonly` **transaction**: `object`

##### Type Declaration

#### formatters.transaction.exclude

> `readonly` **exclude**: `never`[] \| `undefined`

#### formatters.transaction.format

> `readonly` **format**: (`transaction`) => [`z_Transaction`](../type-aliases/z_Transaction.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `transaction` | [`z_TransactionRpc`](../type-aliases/z_TransactionRpc.md) |

##### Returns

[`z_Transaction`](../type-aliases/z_Transaction.md)

#### formatters.transaction.type

> `readonly` **type**: `"transaction"`

#### formatters.transactionReceipt

> `readonly` **transactionReceipt**: `object`

##### Type Declaration

#### formatters.transactionReceipt.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transactionReceipt.format

> **format**: (`args`, `action?`) => [`z_TransactionReceipt`](../type-aliases/z_TransactionReceipt.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`z_TransactionReceiptRpc`](../type-aliases/z_TransactionReceiptRpc.md) |
| `action?` | `string` |

##### Returns

[`z_TransactionReceipt`](../type-aliases/z_TransactionReceipt.md)

#### formatters.transactionReceipt.type

> **type**: `"transactionReceipt"`

#### formatters.transactionRequest

> `readonly` **transactionRequest**: `object`

##### Type Declaration

#### formatters.transactionRequest.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transactionRequest.format

> **format**: (`args`, `action?`) => [`z_TransactionRequestRpc`](../type-aliases/z_TransactionRequestRpc.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`z_TransactionRequest`](../type-aliases/z_TransactionRequest.md) |
| `action?` | `string` |

##### Returns

[`z_TransactionRequestRpc`](../type-aliases/z_TransactionRequestRpc.md)

#### formatters.transactionRequest.type

> **type**: `"transactionRequest"`

### hardfork

> `readonly` **hardfork**: `"t5"`

### id

> **id**: `42431`

### name

> **name**: `"Tempo Testnet (Moderato)"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `6`

#### nativeCurrency.name

> `readonly` **name**: `"USD"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"USD"`

### prepareTransactionRequest

> **prepareTransactionRequest**: \[(`r`, `{ client, error, phase }`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>, \{ `runAt`: readonly \[`"beforeFillTransaction"`, `"afterFillTransactionError"`, `"beforeFillParameters"`, `"afterFillParameters"`\]; \}\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://rpc.moderato.tempo.xyz"`\]

#### rpcUrls.default.webSocket

> `readonly` **webSocket**: readonly \[`"wss://rpc.moderato.tempo.xyz"`\]

### serializers

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: `SerializeTransactionFn`

#### serializers.transactionEnvelope

> `readonly` **transactionEnvelope**: (`{ serializedTransaction, transaction }`) => `Promise`\<`` `0x${string}` ``\>

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `{ serializedTransaction, transaction }` | \{ `serializedTransaction`: `TransactionSerializedGeneric`; `transaction`: `TransactionSerializable`; \} |
| `{ serializedTransaction, transaction }.serializedTransaction` | `TransactionSerializedGeneric` |
| `{ serializedTransaction, transaction }.transaction` | `TransactionSerializable` |

##### Returns

`Promise`\<`` `0x${string}` ``\>

### sourceId?

> `optional` **sourceId?**: `number`

### supportsTransactionReplacementDetection?

> `optional` **supportsTransactionReplacementDetection?**: `boolean`

### testnet

> **testnet**: `true`

### transactionReplacement

> **transactionReplacement**: `object`

#### Type Declaration

#### transactionReplacement.getKey

> `readonly` **getKey**: (`transaction`) => `string`

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `transaction` | \{ `from`: `Address`; `hash`: `` `0x${string}` ``; `nonce`: `number`; \} |
| `transaction.from` | `Address` |
| `transaction.hash` | `` `0x${string}` `` |
| `transaction.nonce` | `number` |

##### Returns

`string`

#### transactionReplacement.getReason

> `readonly` **getReason**: (`{ replaced, replacement }`) => `ReplacementReason`

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `{ replaced, replacement }` | \{ `replaced`: \{ `from`: `Address`; `hash`: `` `0x${string}` ``; `nonce`: `number`; \}; `replacement`: \{ `from`: `Address`; `hash`: `` `0x${string}` ``; `nonce`: `number`; \}; \} |
| `{ replaced, replacement }.replaced` | \{ `from`: `Address`; `hash`: `` `0x${string}` ``; `nonce`: `number`; \} |
| `{ replaced, replacement }.replaced.from` | `Address` |
| `{ replaced, replacement }.replaced.hash` | `` `0x${string}` `` |
| `{ replaced, replacement }.replaced.nonce` | `number` |
| `{ replaced, replacement }.replacement` | \{ `from`: `Address`; `hash`: `` `0x${string}` ``; `nonce`: `number`; \} |
| `{ replaced, replacement }.replacement.from` | `Address` |
| `{ replaced, replacement }.replacement.hash` | `` `0x${string}` `` |
| `{ replaced, replacement }.replacement.nonce` | `number` |

##### Returns

`ReplacementReason`

### verifyHash

> **verifyHash**: (`client`, `parameters`) => `Promise`\<`boolean`\>

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `client` | `Client` |
| `parameters` | `VerifyHashActionParameters` |

#### Returns

`Promise`\<`boolean`\>
