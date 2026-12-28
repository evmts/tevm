[**tevm/actions**](../README.md)

***

[tevm/actions](../README.md) / CallResult

# Type Alias: CallResult

> **CallResult** = `object`

Simulation output or the hash of a submitted transaction. `tevmCall` leaves `rawData` as `0x` for a submitted
transaction, whatever it returned. `tevmContract` reads the output of a mined transaction.

## Properties

| Property | Type |
| ------ | ------ |
| <a id="rawdata"></a> `rawData` | `Hex` |
| <a id="receipt"></a> `receipt?` | `JsonValue` |
| <a id="txhash"></a> `txHash?` | `Hex` |
