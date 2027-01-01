[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / SimulateResult

# Type Alias: SimulateResult

> **SimulateResult** = `object`

Simulation results, transfers, traces, and total gas.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="assetchanges"></a> `assetChanges` | [`AssetChange`](AssetChange.md)[] | - |
| <a id="calls"></a> `calls` | [`SimulateCallResult`](SimulateCallResult.md)[] | - |
| <a id="calltrace"></a> `callTrace` | (`JsonValue` \| `null`)[] \| `null` | Per-call call traces, or `null` when no call was traced. |
| <a id="executionid"></a> `executionId` | `string` | SDK correlation ID for this invocation, independent of the call payload. |
| <a id="statediff"></a> `stateDiff` | (`JsonValue` \| `null`)[] \| `null` | Per-call state diffs, or `null` when no call was traced. |
| <a id="success"></a> `success` | `boolean` | True when every call succeeded. |
| <a id="totalgasused"></a> `totalGasUsed` | `bigint` | - |
