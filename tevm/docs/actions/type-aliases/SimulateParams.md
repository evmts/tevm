[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / SimulateParams

# Type Alias: SimulateParams

> **SimulateParams** = `object`

Simulate ordered calls whose writes are visible to later calls.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="blocktag"></a> `blockTag?` | `string` | Block to simulate on. Defaults to `'latest'`. Backends without `eth_simulateV1` use a reverted-snapshot fallback that supports only `'latest'`, requires exclusive node access, and charges senders gas. |
| <a id="calls"></a> `calls` | readonly [`SimulateCall`](SimulateCall.md)[] | Calls in execution order. |
| <a id="stateoverride"></a> `stateOverride?` | `Record`\<`string`, `JsonValue`\> | Account overrides before the first call. Full storage replacement with `state` requires V1. |
| <a id="trace"></a> `trace?` | `boolean` \| `"replay"` | Request inline inspection for single-call V1 simulations (default true). Unsupported engines return null. Use 'replay' to run two independent debug calls for diagnostic purposes only. |
