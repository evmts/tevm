[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmLightStatus

# Type Alias: ZevmLightStatus

> **ZevmLightStatus** = `object`

Sync state reported by `@evmts/zevm`'s WASM light client. Slots are hex quantities.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="checkpointsource"></a> `checkpointSource` | `"explicit"` \| `"persisted"` \| `"default"` | Where the trusted checkpoint came from. |
| <a id="finalizedslot"></a> `finalizedSlot` | `` `0x${string}` `` | - |
| <a id="lastcheckpoint"></a> `lastCheckpoint` | `` `0x${string}` `` | - |
| <a id="network"></a> `network` | [`ZevmLightNetwork`](ZevmLightNetwork.md) | - |
| <a id="optimisticslot"></a> `optimisticSlot` | `` `0x${string}` `` | - |
| <a id="ready"></a> `ready` | `boolean` | True once the client verified a finalized header and can answer execution requests. |
| <a id="safeslot"></a> `safeSlot` | `` `0x${string}` `` | - |
| <a id="status"></a> `status` | `"syncing"` \| `"synced"` \| `"error"` | - |
