[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / WriteActionCreator

# Type Alias: WriteActionCreator\<THumanReadableAbi, TAddress, TCode, TAddressArgs\>

> **WriteActionCreator**\<`THumanReadableAbi`, `TAddress`, `TCode`, `TAddressArgs`\> = \{ \[TFunctionName in ExtractAbiFunctionNames\<ParseAbi\<THumanReadableAbi\>, "payable" \| "nonpayable"\>\]: (args: TArgs) =\> \{ abi: readonly \[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "payable" \| "nonpayable"\>, ...(...)\[\]\]; functionName: TFunctionName; humanReadableAbi: FormatAbi\<\[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "payable" \| "nonpayable"\>\]\> \} & (TCode extends undefined ? \{\} : \{ code: TCode \}) & (TArgs\["length"\] extends 0 ? \{\} : \{ args: TArgs \}) & TAddressArgs & \{ abi: readonly \[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "payable" \| "nonpayable"\>\]; functionName: TFunctionName; humanReadableAbi: FormatAbi\<\[ExtractAbiFunction\<ParseAbi\<THumanReadableAbi\>, TFunctionName, "payable" \| "nonpayable"\>\]\> \} & (TCode extends undefined ? \{\} : \{ code: TCode \}) & TAddressArgs \}

Defined in: [packages/contract/src/write/WriteActionCreator.ts:34](https://github.com/evmts/tevm/blob/main/packages/contract/src/write/WriteActionCreator.ts#L34)

A mapping of payable and nonpayable contract methods to action creators.
This type provides a way to create type-safe write actions for contract methods.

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
const transfer = token.write.transfer('0x1111111111111111111111111111111111111111', 1000n)
```
