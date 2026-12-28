[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ConsoleLogHandler

# Type Alias: ConsoleLogHandler

> **ConsoleLogHandler** = (`message`, `raw`) => `void`

Receives each decoded Hardhat `console.log` message after an execution request.
A thrown error is emitted as an `error` event on `ZevmEngine.events`. It never changes the
result of the request that produced the message, and later messages are still delivered.

## Parameters

| Parameter | Type |
| ------ | ------ |
| `message` | `string` |
| `raw` | \{ `args`: readonly `unknown`[]; `calldata`: `` `0x${string}` ``; \} |
| `raw.args` | readonly `unknown`[] |
| `raw.calldata` | `` `0x${string}` `` |

## Returns

`void`
