[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / celoAlfajores

# ~~Variable: celoAlfajores~~

> `const` **celoAlfajores**: `object`

## Type Declaration

### ~~blockExplorers~~

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.apiUrl

> `readonly` **apiUrl**: `"https://celo-alfajores.blockscout.com/api"`

#### blockExplorers.default.name

> `readonly` **name**: `"Celo Alfajores Explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://celo-alfajores.blockscout.com"`

### ~~blockTime~~

> **blockTime**: `1000`

### ~~contracts~~

> **contracts**: `object`

#### Type Declaration

#### contracts.disputeGameFactory

> `readonly` **disputeGameFactory**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.17000

> `readonly` **17000**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.17000.address

> `readonly` **address**: `"0xE28AAdcd9883746c0e5068F58f9ea06027b214cb"`

#### contracts.disputeGameFactory.17000.blockCreated

> `readonly` **blockCreated**: `2411324`

#### contracts.gasPriceOracle

> `readonly` **gasPriceOracle**: `object`

##### Type Declaration

#### contracts.gasPriceOracle.address

> `readonly` **address**: `"0x420000000000000000000000000000000000000F"`

#### contracts.l1Block

> `readonly` **l1Block**: `object`

##### Type Declaration

#### contracts.l1Block.address

> `readonly` **address**: `"0x4200000000000000000000000000000000000015"`

#### contracts.l1StandardBridge

> `readonly` **l1StandardBridge**: `object`

##### Type Declaration

#### contracts.l1StandardBridge.17000

> `readonly` **17000**: `object`

##### Type Declaration

#### contracts.l1StandardBridge.17000.address

> `readonly` **address**: `"0xD1B0E0581973c9eB7f886967A606b9441A897037"`

#### contracts.l1StandardBridge.17000.blockCreated

> `readonly` **blockCreated**: `2411324`

#### contracts.l2CrossDomainMessenger

> `readonly` **l2CrossDomainMessenger**: `object`

##### Type Declaration

#### contracts.l2CrossDomainMessenger.address

> `readonly` **address**: `"0x4200000000000000000000000000000000000007"`

#### contracts.l2Erc721Bridge

> `readonly` **l2Erc721Bridge**: `object`

##### Type Declaration

#### contracts.l2Erc721Bridge.address

> `readonly` **address**: `"0x4200000000000000000000000000000000000014"`

#### contracts.l2OutputOracle

> `readonly` **l2OutputOracle**: `object`

##### Type Declaration

#### contracts.l2OutputOracle.17000

> `readonly` **17000**: `object`

##### Type Declaration

#### contracts.l2OutputOracle.17000.address

> `readonly` **address**: `"0x4a2635e9e4f6e45817b1D402ac4904c1d1752438"`

#### contracts.l2OutputOracle.17000.blockCreated

> `readonly` **blockCreated**: `2411324`

#### contracts.l2StandardBridge

> `readonly` **l2StandardBridge**: `object`

##### Type Declaration

#### contracts.l2StandardBridge.address

> `readonly` **address**: `"0x4200000000000000000000000000000000000010"`

#### contracts.l2ToL1MessagePasser

> `readonly` **l2ToL1MessagePasser**: `object`

##### Type Declaration

#### contracts.l2ToL1MessagePasser.address

> `readonly` **address**: `"0x4200000000000000000000000000000000000016"`

#### contracts.multicall3

> `readonly` **multicall3**: `object`

##### Type Declaration

#### contracts.multicall3.address

> `readonly` **address**: `"0xcA11bde05977b3631167028862bE2a173976CA11"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `14569001`

#### contracts.portal

> `readonly` **portal**: `object`

##### Type Declaration

#### contracts.portal.17000

> `readonly` **17000**: `object`

##### Type Declaration

#### contracts.portal.17000.address

> `readonly` **address**: `"0x82527353927d8D069b3B452904c942dA149BA381"`

#### contracts.portal.17000.blockCreated

> `readonly` **blockCreated**: `2411324`

### ~~custom?~~

> `optional` **custom?**: `Record`\<`string`, `unknown`\>

### ~~ensTlds?~~

> `optional` **ensTlds?**: readonly `string`[]

### ~~experimental\_preconfirmationTime?~~

> `optional` **experimental\_preconfirmationTime?**: `number`

### ~~extendSchema?~~

> `optional` **extendSchema?**: `Record`\<`string`, `unknown`\>

### ~~fees~~

> **fees**: `ChainFees`

### ~~formatters~~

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

### ~~id~~

> **id**: `44787`

### ~~name~~

> **name**: `"Alfajores"`

### ~~nativeCurrency~~

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"CELO"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"A-CELO"`

### ~~prepareTransactionRequest?~~

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### ~~rpcUrls~~

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://alfajores-forno.celo-testnet.org"`\]

### ~~serializers~~

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: [`serializeTransactionCelo`](../type-aliases/serializeTransactionCelo.md)

### ~~sourceId?~~

> `optional` **sourceId?**: `number`

### ~~supportsTransactionReplacementDetection?~~

> `optional` **supportsTransactionReplacementDetection?**: `boolean`

### ~~testnet~~

> **testnet**: `true`

### ~~transactionReplacement?~~

> `optional` **transactionReplacement?**: `ChainTransactionReplacement`

### ~~verifyHash?~~

> `optional` **verifyHash?**: (`client`, `parameters`) => `Promise`\<`VerifyHashActionReturnType`\>

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `client` | `Client` |
| `parameters` | `VerifyHashActionParameters` |

#### Returns

`Promise`\<`VerifyHashActionReturnType`\>

## Deprecated

use `celoSepolia` instead
