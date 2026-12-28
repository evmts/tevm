[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / treasureTopaz

# Variable: treasureTopaz

> `const` **treasureTopaz**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.name

> `readonly` **name**: `"Treasure Topaz Block Explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://topaz.treasurescan.io"`

### blockTime

> **blockTime**: `1000`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.multicall3

> `readonly` **multicall3**: `object`

##### Type Declaration

#### contracts.multicall3.address

> `readonly` **address**: `"0xF9cda624FBC7e059355ce98a31693d299FACd963"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `108112`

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

> **id**: `978658`

### name

> **name**: `"Treasure Topaz Testnet"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"MAGIC"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"MAGIC"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://rpc.topaz.treasure.lol"`\]

#### rpcUrls.default.webSocket

> `readonly` **webSocket**: readonly \[`"wss://rpc.topaz.treasure.lol/ws"`\]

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
