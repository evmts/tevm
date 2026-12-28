[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / celoSepolia

# Variable: celoSepolia

> `const` **celoSepolia**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.apiUrl

> `readonly` **apiUrl**: `"https://celo-sepolia.blockscout.com/api"`

#### blockExplorers.default.name

> `readonly` **name**: `"Celo Sepolia Explorer"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://celo-sepolia.blockscout.com/"`

### blockTime

> **blockTime**: `1000`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.disputeGameFactory

> `readonly` **disputeGameFactory**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.11155111

> `readonly` **11155111**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.11155111.address

> `readonly` **address**: `"0x57c45d82d1a995f1e135b8d7edc0a6bb5211cfaa"`

#### contracts.disputeGameFactory.11155111.blockCreated

> `readonly` **blockCreated**: `8825790`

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

#### contracts.l1StandardBridge.11155111

> `readonly` **11155111**: `object`

##### Type Declaration

#### contracts.l1StandardBridge.11155111.address

> `readonly` **address**: `"0xec18a3c30131a0db4246e785355fbc16e2eaf408"`

#### contracts.l1StandardBridge.11155111.blockCreated

> `readonly` **blockCreated**: `8825790`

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

> `readonly` **blockCreated**: `0`

#### contracts.portal

> `readonly` **portal**: `object`

##### Type Declaration

#### contracts.portal.11155111

> `readonly` **11155111**: `object`

##### Type Declaration

#### contracts.portal.11155111.address

> `readonly` **address**: `"0x44ae3d41a335a7d05eb533029917aad35662dcc2"`

#### contracts.portal.11155111.blockCreated

> `readonly` **blockCreated**: `8825790`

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

> **id**: `11142220`

### name

> **name**: `"Celo Sepolia Testnet"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"CELO"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"S-CELO"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://forno.celo-sepolia.celo-testnet.org"`\]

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
