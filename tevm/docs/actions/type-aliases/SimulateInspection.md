[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / SimulateInspection

# Type Alias: SimulateInspection

> **SimulateInspection** = \{ `executionId`: `string`; `source`: `"simulation"`; \} \| \{ `callTrace`: `JsonValue`; `executionId`: `null`; `source`: `"replay"`; `stateDiff`: `JsonValue`; \}

Provenance of trace data. Only inline data belongs to the simulated execution.
Replay fields come from separate debug calls and can observe a different block or state.
