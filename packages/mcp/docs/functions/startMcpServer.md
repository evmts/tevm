[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / startMcpServer

# Function: startMcpServer()

> **startMcpServer**(`options?`): `Promise`\<`void`\>

Defined in: packages/mcp/src/startMcpServer.js:18

Starts the Tevm MCP server over standard input and output.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | \{ `allowedProjectRoots?`: readonly `string`[]; `idleTtlMs?`: `number`; `maximumSessions?`: `number`; \} | Session lifetime and capacity, and the directories a compile `projectRoot` may name (default `[process.cwd()]`). |
| `options.allowedProjectRoots?` | readonly `string`[] | - |
| `options.idleTtlMs?` | `number` | - |
| `options.maximumSessions?` | `number` | - |

## Returns

`Promise`\<`void`\>

Resolves after the stdio transport is connected.

## Example

```js
import { startMcpServer } from '@tevm/mcp'

await startMcpServer()
```
