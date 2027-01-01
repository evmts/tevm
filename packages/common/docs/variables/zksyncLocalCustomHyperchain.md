[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / zksyncLocalCustomHyperchain

# Variable: zksyncLocalCustomHyperchain

> `const` **zksyncLocalCustomHyperchain**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.apiUrl

> `readonly` **apiUrl**: `"http://localhost:15005/api"`

#### blockExplorers.default.name

> `readonly` **name**: `"ZKsync explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"http://localhost:15005/"`

### blockTime

> **blockTime**: `1000`

### contracts?

> `optional` **contracts?**: `object`

#### Type Declaration

#### Index Signature

\[`x`: `string`\]: `ChainContract` \| \{\[`sourceId`: `number`\]: `ChainContract` \| `undefined`; \} \| `undefined`

#### contracts.ensRegistry?

> `optional` **ensRegistry?**: `ChainContract`

#### contracts.ensUniversalResolver?

> `optional` **ensUniversalResolver?**: `ChainContract`

#### contracts.erc6492Verifier?

> `optional` **erc6492Verifier?**: `ChainContract`

#### contracts.multicall3?

> `optional` **multicall3?**: `ChainContract`

### custom

> **custom**: `object`

#### Type Declaration

#### custom.getEip712Domain

> `readonly` **getEip712Domain**: `EIP712DomainFn`

### ensTlds?

> `optional` **ensTlds?**: readonly `string`[]

### experimental\_preconfirmationTime?

> `optional` **experimental\_preconfirmationTime?**: `number`

### extendSchema?

> `optional` **extendSchema?**: `Record`\<`string`, `unknown`\>

### fees?

> `optional` **fees?**: `ChainFees`

### formatters

> **formatters**: `object`

#### Type Declaration

#### formatters.block

> `readonly` **block**: `object`

##### Type Declaration

#### formatters.block.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.block.format

> **format**: (`args`, `action?`) => [`ZkSyncBlock`](../type-aliases/ZkSyncBlock.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`ZkSyncRpcBlock`](../type-aliases/ZkSyncRpcBlock.md) |
| `action?` | `string` |

##### Returns

[`ZkSyncBlock`](../type-aliases/ZkSyncBlock.md)

#### formatters.block.type

> **type**: `"block"`

#### formatters.transaction

> `readonly` **transaction**: `object`

##### Type Declaration

#### formatters.transaction.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transaction.format

> **format**: (`args`, `action?`) => [`ZkSyncTransaction`](../type-aliases/ZkSyncTransaction.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`ZkSyncRpcTransaction`](../type-aliases/ZkSyncRpcTransaction.md) |
| `action?` | `string` |

##### Returns

[`ZkSyncTransaction`](../type-aliases/ZkSyncTransaction.md)

#### formatters.transaction.type

> **type**: `"transaction"`

#### formatters.transactionReceipt

> `readonly` **transactionReceipt**: `object`

##### Type Declaration

#### formatters.transactionReceipt.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transactionReceipt.format

> **format**: (`args`, `action?`) => [`ZkSyncTransactionReceipt`](../type-aliases/ZkSyncTransactionReceipt.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`ZkSyncRpcTransactionReceipt`](../type-aliases/ZkSyncRpcTransactionReceipt.md) |
| `action?` | `string` |

##### Returns

[`ZkSyncTransactionReceipt`](../type-aliases/ZkSyncTransactionReceipt.md)

#### formatters.transactionReceipt.type

> **type**: `"transactionReceipt"`

#### formatters.transactionRequest

> `readonly` **transactionRequest**: `object`

##### Type Declaration

#### formatters.transactionRequest.exclude

> **exclude**: (`"paymaster"` \| `"gasPerPubdata"` \| `"factoryDeps"` \| `"paymasterInput"` \| `"customSignature"`)[] \| `undefined`

#### formatters.transactionRequest.format

> **format**: (`args`, `action?`) => [`ZkSyncRpcTransactionRequest`](../type-aliases/ZkSyncRpcTransactionRequest.md) & `object`

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`ZkSyncTransactionRequest`](../type-aliases/ZkSyncTransactionRequest.md) |
| `action?` | `string` |

##### Returns

[`ZkSyncRpcTransactionRequest`](../type-aliases/ZkSyncRpcTransactionRequest.md) & `object`

#### formatters.transactionRequest.type

> **type**: `"transactionRequest"`

### id

> **id**: `272`

### name

> **name**: `"ZKsync CLI Local Custom Hyperchain"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"BAT"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"BAT"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"http://localhost:15200"`\]

#### rpcUrls.default.webSocket

> `readonly` **webSocket**: readonly \[`"ws://localhost:15201"`\]

### serializers

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: `serializeTransaction`

### sourceId?

> `optional` **sourceId?**: `number`

### supportsTransactionReplacementDetection?

> `optional` **supportsTransactionReplacementDetection?**: `boolean`

### testnet

> **testnet**: `true`

### transactionReplacement?

> `optional` **transactionReplacement?**: `ChainTransactionReplacement`

### verifyHash?

> `optional` **verifyHash?**: (`client`, `parameters`) => `Promise`\<`VerifyHashActionReturnType`\>

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `client` | `Client` |
| `parameters` | `VerifyHashActionParameters` |

#### Returns

`Promise`\<`VerifyHashActionReturnType`\>
