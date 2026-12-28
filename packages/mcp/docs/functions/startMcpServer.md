[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / startMcpServer

# Function: startMcpServer()

> **startMcpServer**(`options?`): `Promise`\<`Server`\<\{ \}, \{ \}, \{\[`key`: `string`\]: `unknown`; \}\>\>

Starts the Tevm MCP server over standard input and output.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | `SessionManagerOptions` & `object` | Session lifetime, capacity, fork URL policy, and directories a compile `projectRoot` may name (default `[process.cwd()]`). |

## Returns

`Promise`\<`Server`\<\{ \}, \{ \}, \{\[`key`: `string`\]: `unknown`; \}\>\>

The connected MCP server handle.

## Example

```js
import { startMcpServer } from '@tevm/mcp'

const server = await startMcpServer()
await server.close()
```
