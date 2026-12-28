[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / parseReplay

# Function: parseReplay()

> **parseReplay**(`text`): `Promise`\<`ReplayBundle`\>

Validates the text of a replay file, including its digest.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `text` | `string` | File contents. |

## Returns

`Promise`\<`ReplayBundle`\>

Validated bundle.

## Throws

When the file is not a replay, has an unsupported version, or was changed after export.

## Example

```js
import { readFile } from 'node:fs/promises'
import { parseReplay } from './parseReplay.js'

const bundle = await parseReplay(await readFile('revert.tevm.json', 'utf8'))
```
