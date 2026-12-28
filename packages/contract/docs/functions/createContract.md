[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / createContract

# Function: createContract()

> **createContract**\<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`, `THumanReadableAbi`\>(`__namedParameters`): [`Contract`](../type-aliases/Contract.md)\<`TName`, `Extract`\<`TAbi`\[`number`\], \{ `anonymous`: `true`; `type`: `"event"`; \}\> *extends* `never` ? `THumanReadableAbi` : `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\>

Defined in: [packages/contract/src/createContract.js:99](https://github.com/evmts/tevm/blob/main/packages/contract/src/createContract.js#L99)

Creates a Tevm Contract instance from a human-readable ABI or JSON ABI.
This function is the core of Tevm's contract interaction capabilities,
allowing for type-safe and easy-to-use contract interfaces.

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-tname"></a> `TName` *extends* `string` | - |
| <a id="type-parameter-tabi"></a> `TAbi` *extends* readonly `string`[] \| `Abi` | - |
| <a id="type-parameter-taddress"></a> `TAddress` *extends* `` `0x${string}` `` \| `undefined` | `undefined` |
| <a id="type-parameter-tbytecode"></a> `TBytecode` *extends* `` `0x${string}` `` \| `undefined` | `undefined` |
| <a id="type-parameter-tdeployedbytecode"></a> `TDeployedBytecode` *extends* `` `0x${string}` `` \| `undefined` | `undefined` |
| <a id="type-parameter-tcode"></a> `TCode` *extends* `` `0x${string}` `` \| `undefined` | `undefined` |
| <a id="type-parameter-thumanreadableabi"></a> `THumanReadableAbi` *extends* readonly `string`[] | `TAbi` *extends* readonly `string`[] ? `TAbi` : `TAbi` *extends* `Abi` ? `FormatAbi`\<`TAbi`\> : `never` |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `__namedParameters` | [`CreateContractParams`](../type-aliases/CreateContractParams.md)\<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\> |

## Returns

[`Contract`](../type-aliases/Contract.md)\<`TName`, `Extract`\<`TAbi`\[`number`\], \{ `anonymous`: `true`; `type`: `"event"`; \}\> *extends* `never` ? `THumanReadableAbi` : `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\>

## Throws

If neither humanReadableAbi nor abi is provided.

## Example

```typescript
import { createContract } from '@tevm/contract'

const contract = createContract({
  name: 'ERC20',
  humanReadableAbi: [
    'function balanceOf(address account) view returns (uint256)',
    'function transfer(address to, uint256 amount) returns (bool)',
    'event Transfer(address indexed from, address indexed to, uint256 value)'
  ] as const,
  address: '0x6B175474E89094C44Da98b954EedeAC495271d0F'
})
```

## See

[Contract](../type-aliases/Contract.md) for the full API of the returned Contract instance.
