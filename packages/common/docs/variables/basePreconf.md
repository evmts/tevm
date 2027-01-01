[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / basePreconf

# Variable: basePreconf

> `const` **basePreconf**: `object`

## Type Declaration

### blockExplorers

> **blockExplorers**: `object`

#### Type Declaration

#### blockExplorers.default

> `readonly` **default**: `object`

##### Type Declaration

#### blockExplorers.default.apiUrl

> `readonly` **apiUrl**: `"https://api.basescan.org/api"`

#### blockExplorers.default.name

> `readonly` **name**: `"Basescan"`

#### blockExplorers.default.url

> `readonly` **url**: `"https://basescan.org"`

### blockTime

> **blockTime**: `200`

### contracts

> **contracts**: `object`

#### Type Declaration

#### contracts.disputeGameFactory

> `readonly` **disputeGameFactory**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.1

> `readonly` **1**: `object`

##### Type Declaration

#### contracts.disputeGameFactory.1.address

> `readonly` **address**: `"0x43edB88C4B80fDD2AdFF2412A7BebF9dF42cB40e"`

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

#### contracts.l1StandardBridge.1

> `readonly` **1**: `object`

##### Type Declaration

#### contracts.l1StandardBridge.1.address

> `readonly` **address**: `"0x3154Cf16ccdb4C6d922629664174b904d80F2C35"`

#### contracts.l1StandardBridge.1.blockCreated

> `readonly` **blockCreated**: `17482143`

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

#### contracts.l2OutputOracle.1

> `readonly` **1**: `object`

##### Type Declaration

#### contracts.l2OutputOracle.1.address

> `readonly` **address**: `"0x56315b90c40730925ec5485cf004d835058518A0"`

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

> `readonly` **address**: `"0xca11bde05977b3631167028862be2a173976ca11"`

#### contracts.multicall3.blockCreated

> `readonly` **blockCreated**: `5022`

#### contracts.portal

> `readonly` **portal**: `object`

##### Type Declaration

#### contracts.portal.1

> `readonly` **1**: `object`

##### Type Declaration

#### contracts.portal.1.address

> `readonly` **address**: `"0x49048044D57e1C92A77f79988d21Fa8fAF74E97e"`

#### contracts.portal.1.blockCreated

> `readonly` **blockCreated**: `17482143`

### custom?

> `optional` **custom?**: `Record`\<`string`, `unknown`\>

### ensTlds?

> `optional` **ensTlds?**: readonly `string`[]

### experimental\_preconfirmationTime

> **experimental\_preconfirmationTime**: `200`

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

> **format**: (`args`, `action?`) => [`OpStackBlock`](../type-aliases/OpStackBlock.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`OpStackRpcBlock`](../type-aliases/OpStackRpcBlock.md) |
| `action?` | `string` |

##### Returns

[`OpStackBlock`](../type-aliases/OpStackBlock.md)

#### formatters.block.type

> **type**: `"block"`

#### formatters.transaction

> `readonly` **transaction**: `object`

##### Type Declaration

#### formatters.transaction.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transaction.format

> **format**: (`args`, `action?`) => [`OpStackTransaction`](../type-aliases/OpStackTransaction.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`OpStackRpcTransaction`](../type-aliases/OpStackRpcTransaction.md) |
| `action?` | `string` |

##### Returns

[`OpStackTransaction`](../type-aliases/OpStackTransaction.md)

#### formatters.transaction.type

> **type**: `"transaction"`

#### formatters.transactionReceipt

> `readonly` **transactionReceipt**: `object`

##### Type Declaration

#### formatters.transactionReceipt.exclude

> **exclude**: \[\] \| `undefined`

#### formatters.transactionReceipt.format

> **format**: (`args`, `action?`) => [`OpStackTransactionReceipt`](../type-aliases/OpStackTransactionReceipt.md)

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | [`OpStackRpcTransactionReceipt`](../type-aliases/OpStackRpcTransactionReceipt.md) |
| `action?` | `string` |

##### Returns

[`OpStackTransactionReceipt`](../type-aliases/OpStackTransactionReceipt.md)

#### formatters.transactionReceipt.type

> **type**: `"transactionReceipt"`

### id

> **id**: `8453`

### name

> **name**: `"Base"`

### nativeCurrency

> **nativeCurrency**: `object`

#### Type Declaration

#### nativeCurrency.decimals

> `readonly` **decimals**: `18`

#### nativeCurrency.name

> `readonly` **name**: `"Ether"`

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

> `readonly` **http**: readonly \[`"https://mainnet-preconf.base.org"`\]

### serializers

> **serializers**: `object`

#### Type Declaration

#### serializers.transaction

> `readonly` **transaction**: [`serializeTransactionOpStack`](../type-aliases/serializeTransactionOpStack.md)

### sourceId

> **sourceId**: `1`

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
