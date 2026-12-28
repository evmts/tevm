[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / celo

# Variable: celo

> `const` **celo**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.apiUrl

> `readonly` **apiUrl**: `"https://api.celoscan.io/api"`

#### blockExplorers.default.name

> `readonly` **name**: `"Celo Explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://celoscan.io"`

### blockTime

> **blockTime**: `1000`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.multicall3

> `readonly` **multicall3**: `object`

##### Type Declaration

#### contracts.multicall3.address

> `readonly` **address**: `"0xcA11bde05977b3631167028862bE2a173976CA11"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `13112599`

### custom?

> `optional` **custom?**: `Record`\<`string`, `unknown`\>

### ensTlds?

> `optional` **ensTlds?**: readonly `string`[]

### experimental\_preconfirmationTime?

> `optional` **experimental\_preconfirmationTime?**: `number`

### extendSchema?

> `optional` **extendSchema?**: `Record`\<`string`, `unknown`\>

### fees

> **fees**: `ChainFees`

### formatters

> **formatters**: `object`

#### Type Declaration

#### formatters.block

> `readonly` **block**: `object`

##### Type Declaration

#### formatters.block.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.block.format

> **format**: (`args`, `action?`) => [`CeloBlock`](../type-aliases/CeloBlock.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`CeloRpcBlock`](../type-aliases/CeloRpcBlock.md) |
| `action?` | `string` |

##### Returns

[`CeloBlock`](../type-aliases/CeloBlock.md)

#### formatters.block.type

> **type**: `"block"`

#### formatters.transaction

> `readonly` **transaction**: `object`

##### Type Declaration

#### formatters.transaction.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transaction.format

> **format**: (`args`, `action?`) => [`CeloTransaction`](../type-aliases/CeloTransaction.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`CeloRpcTransaction`](../type-aliases/CeloRpcTransaction.md) |
| `action?` | `string` |

##### Returns

[`CeloTransaction`](../type-aliases/CeloTransaction.md)

#### formatters.transaction.type

> **type**: `"transaction"`

#### formatters.transactionRequest

> `readonly` **transactionRequest**: `object`

##### Type Declaration

#### formatters.transactionRequest.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transactionRequest.format

> **format**: (`args`, `action?`) => [`CeloRpcTransactionRequest`](../type-aliases/CeloRpcTransactionRequest.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`CeloTransactionRequest`](../type-aliases/CeloTransactionRequest.md) |
| `action?` | `string` |

##### Returns

[`CeloRpcTransactionRequest`](../type-aliases/CeloRpcTransactionRequest.md)

#### formatters.transactionRequest.type

> **type**: `"transactionRequest"`

### id

> **id**: `42220`

### name

> **name**: `"Celo"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"CELO"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"CELO"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://forno.celo.org"`\]

### serializers

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: [`serializeTransactionCelo`](../type-aliases/serializeTransactionCelo.md)

### sourceId?

> `optional` **sourceId?**: `number`

### supportsTransactionReplacementDetection?

> `optional` **supportsTransactionReplacementDetection?**: `boolean`

### testnet

> **testnet**: `false`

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
