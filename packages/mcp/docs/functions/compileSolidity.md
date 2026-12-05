[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / compileSolidity

# Function: compileSolidity()

> **compileSolidity**(`input`, `options?`): `object`

Defined in: packages/mcp/src/compileSolidity.js:91

Compiles Solidity with the bundled solc compiler. Accepts one `source` file, a `sources` map for
multi-file projects, and a `projectRoot` whose `.sol` files, `foundry.toml`, `remappings.txt`, and `lib/`
satisfy imports. `projectRoot` must lie inside one of `allowedProjectRoots` (default: `process.cwd()`),
and imports never resolve outside `projectRoot` or to non-`.sol` files.

## Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | `CompileInput` | Solidity sources and compiler options. |
| `options?` | `CompileOptions` | Directories a `projectRoot` may name. Defaults to `[process.cwd()]`. |

## Returns

`object`

The selected contract artifact.

### abi

> **abi**: `Record`\<`string`, `unknown`\>[]

### bytecode

> **bytecode**: `` `0x${string}` ``

### compilerVersion

> **compilerVersion**: `string`

### contractName

> **contractName**: `string`

### deployedBytecode

> **deployedBytecode**: `` `0x${string}` ``

### sourceName

> **sourceName**: `string`

### warnings

> **warnings**: `string`[]

## Example

```js
import { compileSolidity } from '@tevm/mcp'

const artifact = compileSolidity({
  source: 'contract Counter { uint public count; }',
  contractName: 'Counter',
})
console.log(artifact.bytecode)
```
