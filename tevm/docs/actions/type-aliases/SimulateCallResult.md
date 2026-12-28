[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / SimulateCallResult

# Type Alias: SimulateCallResult

> **SimulateCallResult** = `object`

Decoded call result or revert details.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="calltrace"></a> `callTrace` | `JsonValue` \| `null` | `callTracer` output, or `null` when the backend cannot trace. |
| <a id="error"></a> `error?` | [`SimulateRevert`](SimulateRevert.md) | - |
| <a id="gasused"></a> `gasUsed` | `bigint` | - |
| <a id="inspection"></a> `inspection` | [`SimulateInspection`](SimulateInspection.md) \| `null` | Identifies inline data or contains the separately requested replay. |
| <a id="logs"></a> `logs` | [`SimulateLog`](SimulateLog.md)[] | Events after excluding V1 native transfer markers by address and event shape. |
| <a id="maxusedgas"></a> `maxUsedGas?` | `bigint` | Peak gas consumed before refunds when reported by the engine. |
| <a id="rawlogs"></a> `rawLogs?` | [`SimulateLog`](SimulateLog.md)[] | Original event list in backend order when a V1 transfer marker was filtered. A contract at the reserved address can emit an indistinguishable event. Use `rawLogs ?? logs` to preserve every log without guessing its origin. |
| <a id="result"></a> `result?` | `unknown` | Decoded return value when the supplied ABI matches the return bytes. Otherwise read `returnData`. |
| <a id="returndata"></a> `returnData` | `Hex` | - |
| <a id="statediff"></a> `stateDiff` | `JsonValue` \| `null` | `prestateTracer` output with `diffMode: true`, or `null` when the backend cannot trace. |
| <a id="success"></a> `success` | `boolean` | - |
