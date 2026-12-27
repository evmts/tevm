[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ConsoleLogEvent

# Type Alias: ConsoleLogEvent

> **ConsoleLogEvent** = `object`

A decoded Hardhat `console.log` call captured by the native engine.
Emitted as the `consoleLog` event on `ZevmEngine.events`.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="args"></a> `args` | readonly `unknown`[] | ABI-decoded arguments: bigint, string, boolean, checksummed address or hex bytes. |
| <a id="calldata"></a> `calldata` | `` `0x${string}` `` | Raw calldata sent to the console address, including the selector. |
| <a id="message"></a> `message` | `string` | `util.format`-style rendering, as printed by Hardhat. |
| <a id="signature"></a> `signature` | `string` | Canonical Solidity signature, for example `log(string,uint256)`. |
