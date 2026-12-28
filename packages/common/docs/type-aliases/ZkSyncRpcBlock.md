[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / ZkSyncRpcBlock

# Type Alias: ZkSyncRpcBlock\<blockTag, includeTransactions\>

> **ZkSyncRpcBlock**\<`blockTag`, `includeTransactions`\> = [`Assign`](Assign.md)\<`RpcBlock`\<`blockTag`, `includeTransactions`, [`ZkSyncRpcTransaction`](ZkSyncRpcTransaction.md)\<`blockTag` *extends* `"pending"` ? `true` : `false`\>\>, \{ `l1BatchNumber`: `Hex` \| `null`; `l1BatchTimestamp`: `Hex` \| `null`; \}\>

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-blocktag"></a> `blockTag` *extends* `BlockTag` | `BlockTag` |
| <a id="type-parameter-includetransactions"></a> `includeTransactions` *extends* `boolean` | `boolean` |
