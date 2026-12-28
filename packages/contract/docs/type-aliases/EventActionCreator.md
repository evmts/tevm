[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / EventActionCreator

# Type Alias: EventActionCreator\<TSourceAbi, TBytecode, TDeployedBytecode, TAddress, TAddressArgs, TAbi\>

> **EventActionCreator**\<`TSourceAbi`, `TBytecode`, `TDeployedBytecode`, `TAddress`, `TAddressArgs`, `TAbi`\> = \{ \[TEventName in ExtractAbiEventNames\<TAbi\>\]: (params: Pick\<CreateEventFilterParameters\<ExtractAbiEvent\<TAbi, TEventName\>, TAbi, TStrict, TFromBlock, TToBlock, TEventName, MaybeExtractEventArgsFromAbi\<TAbi, TEventName\>\>, "fromBlock" \| "toBlock" \| "args" \| "strict"\>) =\> CreateEventFilterParameters\<ExtractAbiEvent\<TAbi, TEventName\>, TAbi, TStrict, TFromBlock, TToBlock, TEventName, MaybeExtractEventArgsFromAbi\<TAbi, TEventName\>\> & \{ abi: \[ExtractAbiEvent\<TAbi, TEventName\>\]; bytecode: TBytecode; deployedBytecode: TDeployedBytecode; eventName: TEventName \} & \{ abi: \[ExtractAbiEvent\<TAbi, TEventName\>\]; bytecode: TBytecode; deployedBytecode: TDeployedBytecode; eventName: TEventName; humanReadableAbi: FormatAbi\<\[ExtractAbiEvent\<TAbi, TEventName\>\]\> \} & TAddressArgs \}

Defined in: [packages/contract/src/event/EventActionCreator.ts:52](https://github.com/evmts/tevm/blob/main/packages/contract/src/event/EventActionCreator.ts#L52)

A mapping of event names to action creators for events. Can be used to create event filters in a typesafe way.

## Type Parameters

| Type Parameter | Default type | Description |
| ------ | ------ | ------ |
| <a id="type-parameter-tsourceabi"></a> `TSourceAbi` *extends* `Abi` \| readonly `string`[] | - | The JSON or human-readable ABI of the contract. |
| <a id="type-parameter-tbytecode"></a> `TBytecode` *extends* `Hex` \| `undefined` | - | The bytecode of the contract. |
| <a id="type-parameter-tdeployedbytecode"></a> `TDeployedBytecode` *extends* `Hex` \| `undefined` | - | The deployed bytecode of the contract. |
| <a id="type-parameter-taddress"></a> `TAddress` *extends* `Address` \| `undefined` | - | The address of the contract. |
| <a id="type-parameter-taddressargs"></a> `TAddressArgs` | `TAddress` *extends* `undefined` ? `object` : `object` | Additional arguments for the address. |
| <a id="type-parameter-tabi"></a> `TAbi` *extends* `Abi` | `TSourceAbi` *extends* readonly `string`[] ? `ParseAbi`\<`TSourceAbi`\> : `Extract`\<`TSourceAbi`, `Abi`\> | The JSON ABI used to construct event filters. |

## Example

```typescript
import { ERC20 } from '@tevm/contract'

const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
const filter = token.events.Transfer({ args: { from: '0x1111111111111111111111111111111111111111' } })
```
