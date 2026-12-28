[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / CallParams

# Type Alias: CallParams

> **CallParams** = `object`

Native call parameters. State overrides use the standard eth_call wire shape.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="addtoblockchain"></a> `addToBlockchain?` | `boolean` | Require a mined, successful receipt. A pending or reverted transaction throws with its hash. |
| <a id="addtomempool"></a> `addToMempool?` | `boolean` | - |
| <a id="blocktag"></a> `blockTag?` | `string` | - |
| <a id="code"></a> `code?` | `Hex` | Runtime bytecode to simulate at the destination. Addressless simulations use the zero address. |
| <a id="data"></a> `data?` | `Hex` | - |
| <a id="from"></a> `from?` | `Address` | - |
| <a id="gas"></a> `gas?` | `bigint` | - |
| <a id="gasprice"></a> `gasPrice?` | `bigint` | - |
| <a id="maxfeepergas"></a> `maxFeePerGas?` | `bigint` | - |
| <a id="maxpriorityfeepergas"></a> `maxPriorityFeePerGas?` | `bigint` | - |
| <a id="nonce"></a> `nonce?` | `bigint` | - |
| <a id="stateoverride"></a> `stateOverride?` | `Record`\<`string`, `JsonValue`\> | - |
| <a id="to"></a> `to?` | `Address` | - |
| <a id="value"></a> `value?` | `bigint` | - |
