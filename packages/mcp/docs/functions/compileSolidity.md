[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / compileSolidity

# Function: compileSolidity()

> **compileSolidity**(`input`, `options?`): `object`

Compiles a single `source` or a `sources` map with the bundled solc compiler on first use.
Set `projectRoot` to resolve local Solidity imports with Foundry remappings. It must be inside
one of `allowedProjectRoots`. The default allowed root is the current working directory.

Omitting `contractName` selects the first contract in alphabetical order with usable bytecode
in the primary source. Name an interface or an unlinked contract explicitly to get its diagnostic.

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
