[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / ZkSyncLog

# Type Alias: ZkSyncLog\<quantity, index, pending, abiEvent, strict, abi, eventName\>

> **ZkSyncLog**\<`quantity`, `index`, `pending`, `abiEvent`, `strict`, `abi`, `eventName`\> = `Log_`\<`quantity`, `index`, `pending`, `abiEvent`, `strict`, `abi`, `eventName`\> & `object`

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-quantity"></a> `quantity` | `bigint` |
| <a id="type-parameter-index"></a> `index` | `number` |
| <a id="type-parameter-pending"></a> `pending` *extends* `boolean` | `boolean` |
| <a id="type-parameter-abievent"></a> `abiEvent` *extends* `AbiEvent` \| `undefined` | `undefined` |
| <a id="type-parameter-strict"></a> `strict` *extends* `boolean` \| `undefined` | `undefined` |
| <a id="type-parameter-abi"></a> `abi` *extends* `Abi` \| readonly `unknown`[] \| `undefined` | `abiEvent` *extends* `AbiEvent` ? \[`abiEvent`\] : `undefined` |
| <a id="type-parameter-eventname"></a> `eventName` *extends* `string` \| `undefined` | `abiEvent` *extends* `AbiEvent` ? `abiEvent`\[`"name"`\] : `undefined` |

## Type Declaration

### l1BatchNumber

> **l1BatchNumber**: `quantity` \| `null`

### logType

> **logType**: `Hex` \| `null`

### transactionLogIndex

> **transactionLogIndex**: `index`
