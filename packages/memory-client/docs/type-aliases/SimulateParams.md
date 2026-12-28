[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / SimulateParams

# Type Alias: SimulateParams

> **SimulateParams** = `object`

Simulate ordered calls whose writes are visible to later calls.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="blocktag"></a> `blockTag?` | `string` | Block to simulate on. Defaults to `'latest'`. Backends without `eth_simulateV1` use a reverted-snapshot fallback that supports only `'latest'`, requires exclusive node access, and charges senders gas. |
| <a id="calls"></a> `calls` | readonly [`SimulateCall`](SimulateCall.md)[] | Calls in execution order. |
| <a id="stateoverride"></a> `stateOverride?` | `Record`\<`string`, `JsonValue`\> | Account overrides before the first call. Full storage replacement with `state` requires V1. |
| <a id="trace"></a> `trace?` | `boolean` | Collect `prestateTracer` diffs and `callTracer` output. Defaults to `true`. Traces are `null` for multi-call `eth_simulateV1` bundles or when the backend lacks tracer support. |
