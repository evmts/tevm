[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / abstract

# Variable: abstract

> `const` **abstract**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.name

> `readonly` **name**: `"Etherscan"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://abscan.org"`

#### blockExplorers.native

> `readonly` **native**: `object`

##### Type Declaration

#### blockExplorers.native.name

> `readonly` **name**: `"Abstract Explorer"`

#### blockExplorers.native.url

> `readonly` **url**: `"https://explorer.mainnet.abs.xyz"`

### blockTime

> **blockTime**: `200`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.erc6492Verifier

> `readonly` **erc6492Verifier**: `object`

##### Type Declaration

#### contracts.erc6492Verifier.address

> `readonly` **address**: `"0xfB688330379976DA81eB64Fe4BF50d7401763B9C"`

#### contracts.erc6492Verifier.blockCreated

> `readonly` **blockCreated**: `5263`

#### contracts.multicall3

> `readonly` **multicall3**: `object`

##### Type Declaration

#### contracts.multicall3.address

> `readonly` **address**: `"0xAa4De41dba0Ca5dCBb288b7cC6b708F3aaC759E7"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `5288`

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

> **id**: `2741`

### name

> **name**: `"Abstract"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"ETH"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"ETH"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://api.mainnet.abs.xyz"`\]

#### rpcUrls.default.webSocket

> `readonly` **webSocket**: readonly \[`"wss://api.mainnet.abs.xyz/ws"`\]

### serializers

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: `serializeTransaction`

### sourceId?

> `optional` **sourceId?**: `number`

### supportsTransactionReplacementDetection?

> `optional` **supportsTransactionReplacementDetection?**: `boolean`

### testnet?

> `optional` **testnet?**: `boolean`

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
