[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / ReadActionCreator

# Type Alias: ReadActionCreator\<THumanReadableAbi, TAddress, TCode, TAddressArgs\>

> **ReadActionCreator**\<`THumanReadableAbi`, `TAddress`, `TCode`, `TAddressArgs`\> = \{ \[TFunctionName in ExtractAbiFunctionNames\<ParseAbi\<THumanReadableAbi\>, "pure" \| "view"\>\]: (args: TArgs) =\> \{ abi: readonly \[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "pure" \| "view"\>, ...(...)\[\]\]; functionName: TFunctionName; humanReadableAbi: FormatAbi\<\[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "pure" \| "view"\>\]\> \} & (TCode extends undefined ? \{\} : \{ code: TCode \}) & (TArgs\["length"\] extends 0 ? \{\} : \{ args: TArgs \}) & TAddressArgs & \{ abi: readonly \[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "pure" \| "view"\>\]; functionName: TFunctionName; humanReadableAbi: FormatAbi\<\[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "pure" \| "view"\>\]\> \} & (TCode extends undefined ? \{\} : \{ code: TCode \}) & TAddressArgs \}

Defined in: [packages/contract/src/read/ReadActionCreator.ts:34](https://github.com/evmts/tevm/blob/main/packages/contract/src/read/ReadActionCreator.ts#L34)

A mapping of view and pure contract methods to action creators.
This type provides a way to create type-safe read actions for contract methods.

## Type Parameters

| Type Parameter | Default type | Description |
| ------ | ------ | ------ |
| <a id="type-parameter-thumanreadableabi"></a> `THumanReadableAbi` *extends* readonly `string`[] | - | The human-readable ABI of the contract. |
| <a id="type-parameter-taddress"></a> `TAddress` *extends* `Address` \| `undefined` | - | The address of the contract (optional). |
| <a id="type-parameter-tcode"></a> `TCode` *extends* `Hex` \| `undefined` | - | The runtime bytecode of the contract (optional). |
| <a id="type-parameter-taddressargs"></a> `TAddressArgs` | `TAddress` *extends* `undefined` ? `object` : `object` | Additional arguments for the address (derived from TAddress). |

## Example

```typescript
import { ERC20 } from '@tevm/contract'

const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
const balance = token.read.balanceOf('0x1111111111111111111111111111111111111111')
```
