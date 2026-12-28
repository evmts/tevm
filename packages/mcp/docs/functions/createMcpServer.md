[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / createMcpServer

# Function: createMcpServer()

> **createMcpServer**(`options?`): `Server`\<\{ \}, \{ \}, \{\[`key`: `string`\]: `unknown`; \}\>

Creates the Tevm MCP protocol server and its isolated session store.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | `SessionManagerOptions` & `object` | Session lifetime, capacity, fork URL policy, directories that compile and replay tools may use (default `[process.cwd()]`), and the tools to offer. `replay` offers only the three revert tools, which saves context in the agent. |

## Returns

`Server`\<\{ \}, \{ \}, \{\[`key`: `string`\]: `unknown`; \}\>

An unconnected MCP server.

## Example

```js
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createMcpServer } from '@tevm/mcp'

const server = createMcpServer()
await server.connect(new StdioServerTransport())
```
