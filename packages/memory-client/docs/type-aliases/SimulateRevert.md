[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / SimulateRevert

# Type Alias: SimulateRevert

> **SimulateRevert** = `object`

Decoded revert with optional reason or panic code.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="args"></a> `args?` | readonly `unknown`[] | - |
| <a id="data"></a> `data` | `Hex` | Raw revert data, or `0x` when the backend returned none. |
| <a id="errorname"></a> `errorName?` | `string` | - |
| <a id="message"></a> `message` | `string` | - |
| <a id="paniccode"></a> `panicCode?` | `bigint` | - |
| <a id="reason"></a> `reason?` | `string` | - |
