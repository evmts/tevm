[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / opBNBTestnet

# Variable: opBNBTestnet

> `const` **opBNBTestnet**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.name

> `readonly` **name**: `"opbnbscan"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://testnet.opbnbscan.com"`

### blockTime?

> `optional` **blockTime?**: `number`

### contracts

> **contracts**: `object`

#### Type Declaration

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

#### contracts.l1StandardBridge.97

> `readonly` **97**: `object`

##### Type Declaration

#### contracts.l1StandardBridge.97.address

> `readonly` **address**: `"0x677311Fd2cCc511Bbc0f581E8d9a07B033D5E840"`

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

#### contracts.l2OutputOracle.97

> `readonly` **97**: `object`

##### Type Declaration

#### contracts.l2OutputOracle.97.address

> `readonly` **address**: `"0xFf2394Bb843012562f4349C6632a0EcB92fC8810"`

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

> `readonly` **blockCreated**: `3705108`

#### contracts.portal

> `readonly` **portal**: `object`

##### Type Declaration

#### contracts.portal.97

> `readonly` **97**: `object`

##### Type Declaration

#### contracts.portal.97.address

> `readonly` **address**: `"0x4386C8ABf2009aC0c263462Da568DD9d46e52a31"`

### custom?

> `optional` **custom?**: `Record`\<`string`, `unknown`\>

### ensTlds?

> `optional` **ensTlds?**: readonly `string`[]

### experimental\_preconfirmationTime?

> `optional` **experimental\_preconfirmationTime?**: `number`

### extendSchema?

> `optional` **extendSchema?**: `Record`\<`string`, `unknown`\>

### fees?

> `optional` **fees?**: `ChainFees`

### formatters?

> `optional` **formatters?**: `undefined`

### id

> **id**: `5611`

### name

> **name**: `"opBNB Testnet"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"tBNB"`

#### nativeCurrency.symbol

> `readonly` **symbol**: `"tBNB"`

### prepareTransactionRequest?

> `optional` **prepareTransactionRequest?**: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| \[`fn`: ((`args`, `options`) => `Promise`\<`PrepareTransactionRequestParameters` \| `undefined`\>) \| `undefined`, `options`: `object`\]

### rpcUrls

> **rpcUrls**: `object`

#### Type Declaration

#### rpcUrls.default

> `readonly` **default**: `object`

##### Type Declaration

#### rpcUrls.default.http

> `readonly` **http**: readonly \[`"https://opbnb-testnet-rpc.bnbchain.org"`\]

### serializers?

> `optional` **serializers?**: `ChainSerializers`

### sourceId

> **sourceId**: `97`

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
