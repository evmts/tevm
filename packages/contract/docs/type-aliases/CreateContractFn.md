[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / CreateContractFn

# Type Alias: CreateContractFn

> **CreateContractFn** = \<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`, `THumanReadableAbi`\>(`{
	name,
	humanReadableAbi,
	bytecode,
	deployedBytecode,
	code,
}`) => [`Contract`](Contract.md)\<`TName`, `Extract`\<`TAbi`\[`number`\], \{ `anonymous`: `true`; `type`: `"event"`; \}\> *extends* `never` ? `THumanReadableAbi` : `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\>

Defined in: [packages/contract/src/CreateContractFn.ts:69](https://github.com/evmts/tevm/blob/main/packages/contract/src/CreateContractFn.ts#L69)

Type of `createContract` factory function.
Creates a tevm Contract instance from a human readable ABI or JSON ABI.

## Type Parameters

| Type Parameter | Default type | Description |
| ------ | ------ | ------ |
| <a id="type-parameter-__typetname"></a> `TName` *extends* `string` | - | The name of the contract |
| <a id="type-parameter-__typetabi"></a> `TAbi` *extends* readonly `string`[] \| `Abi` | - | The ABI type (either string[] for human readable or Abi for JSON) |
| <a id="type-parameter-__typetaddress"></a> `TAddress` *extends* `undefined` \| `Address` | `undefined` | The contract address type (optional) |
| <a id="type-parameter-__typetbytecode"></a> `TBytecode` *extends* `undefined` \| `Hex` | `undefined` | The contract bytecode type (optional) |
| <a id="type-parameter-__typetdeployedbytecode"></a> `TDeployedBytecode` *extends* `undefined` \| `Hex` | `undefined` | The deployed bytecode type (optional) |
| <a id="type-parameter-__typetcode"></a> `TCode` *extends* `undefined` \| `Hex` | `undefined` | The encoded creation bytecode type (optional) |
| <a id="type-parameter-__typethumanreadableabi"></a> `THumanReadableAbi` *extends* readonly `string`[] | `TAbi` *extends* readonly `string`[] ? `TAbi` : `TAbi` *extends* `Abi` ? `FormatAbi`\<`TAbi`\> : `never` | - |

## Parameters

| Parameter | Type |
| ------ | ------ |
| `{ 	name, 	humanReadableAbi, 	bytecode, 	deployedBytecode, 	code, }` | [`CreateContractParams`](CreateContractParams.md)\<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\> |

## Returns

[`Contract`](Contract.md)\<`TName`, `Extract`\<`TAbi`\[`number`\], \{ `anonymous`: `true`; `type`: `"event"`; \}\> *extends* `never` ? `THumanReadableAbi` : `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\>

## Examples

Using a human-readable ABI:
```typescript
import { createContract } from '@tevm/contract'

const token = createContract({
  name: 'Token',
  humanReadableAbi: [
    'function balanceOf(address account) view returns (uint256)',
    'function transfer(address to, uint256 amount) returns (bool)',
    'event Transfer(address indexed from, address indexed to, uint256 value)',
  ] as const,
  address: '0x2222222222222222222222222222222222222222',
})
```

Using a JSON ABI:
```typescript
import { createContract } from '@tevm/contract'

const jsonAbi = [
  {
    type: 'function',
    name: 'balanceOf',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'transfer',
    inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }],
    outputs: [{ type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { name: 'from', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
    ],
  },
] as const
const token = createContract({ name: 'Token', abi: jsonAbi })
const account = '0x1111111111111111111111111111111111111111'
const balance = token.read.balanceOf(account)
const transfer = token.write.transfer(account, 1000n)
const filter = token.events.Transfer({ args: { from: account } })
```
