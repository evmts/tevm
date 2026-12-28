[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / createMcpServer

# Function: createMcpServer()

> **createMcpServer**(`options?`): `Server`\<\{ \}, \{ \}, \{\[`key`: `string`\]: `unknown`; \}\>

Creates the Tevm MCP protocol server and its isolated session store.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | `SessionManagerOptions` & `object` | Session lifetime, capacity, fork URL policy, and directories `evm_compile_solidity` may read as `projectRoot` (default `[process.cwd()]`). |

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
