[**@tevm/contract**](../README.md)

***

[@tevm/contract](../globals.md) / Contract

# Type Alias: Contract\<TName, TAbi, TAddress, TBytecode, TDeployedBytecode, TCode\>

> **Contract**\<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\> = `object`

Defined in: [packages/contract/src/Contract.ts:53](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L53)

Represents a specific contract with its ABI and optional bytecode.
Contracts provide type-safe interfaces for interacting with smart contracts,
including read and write methods, event filtering, and deployment.

## Examples

Creating and using a Contract instance:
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

const account = '0x1111111111111111111111111111111111111111'
const balance = token.read.balanceOf(account)
const transfer = token.write.transfer(account, 1000n)
const filter = token.events.Transfer({ args: { from: account } })
```

Encode a call to a deployed contract with viem:
```typescript
import { ERC20 } from '@tevm/contract'
import { encodeFunctionData } from 'viem'

const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')
const action = token.read.balanceOf('0x1111111111111111111111111111111111111111')
const request = { to: action.to, data: encodeFunctionData(action) }
```

## Type Parameters

| Type Parameter | Default type | Description |
| ------ | ------ | ------ |
| <a id="type-parameter-tname"></a> `TName` *extends* `string` | - | The name of the contract |
| <a id="type-parameter-tabi"></a> `TAbi` *extends* `Abi` \| readonly `string`[] | - | The JSON or human-readable ABI of the contract |
| <a id="type-parameter-taddress"></a> `TAddress` *extends* `undefined` \| `Address` | `undefined` | The address of the contract (optional) |
| <a id="type-parameter-tbytecode"></a> `TBytecode` *extends* `undefined` \| `Hex` | `undefined` | The creation bytecode of the contract (optional) |
| <a id="type-parameter-tdeployedbytecode"></a> `TDeployedBytecode` *extends* `undefined` \| `Hex` | `undefined` | The deployed bytecode of the contract (optional) |
| <a id="type-parameter-tcode"></a> `TCode` *extends* `undefined` \| `Hex` | `undefined` | The runtime bytecode of the contract (optional) |

## Properties

| Property | Type | Description | Defined in |
| ------ | ------ | ------ | ------ |
| <a id="abi"></a> `abi` | `JsonAbi`\<`TAbi`\> | The JSON ABI of the contract. **Example** `import { ERC20 } from '@tevm/contract' const abi = ERC20.abi` | [packages/contract/src/Contract.ts:77](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L77) |
| <a id="address"></a> `address` | `TAddress` | The configured address of the contract. If not set, it will be undefined. Use `withAddress` to set or change it. The runtime value is checksummed, so its casing may differ from the supplied address literal. | [packages/contract/src/Contract.ts:66](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L66) |
| <a id="bytecode"></a> `bytecode` | `TBytecode` | The creation bytecode of the contract. | [packages/contract/src/Contract.ts:87](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L87) |
| <a id="code"></a> `code` | `TCode` | The creation bytecode encoded with constructor arguments for a deployless call. | [packages/contract/src/Contract.ts:82](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L82) |
| <a id="deploy"></a> `deploy` | (...`args`) => `EncodeDeployDataParameters`\<`JsonAbi`\<`TAbi`\>\> | Action creator for deploying the contract. **Example** `import { SimpleContract } from '@tevm/contract' const deployment = SimpleContract.deploy(42n)` | [packages/contract/src/Contract.ts:155](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L155) |
| <a id="deployedbytecode"></a> `deployedBytecode` | `TDeployedBytecode` | The deployed bytecode of the contract. | [packages/contract/src/Contract.ts:92](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L92) |
| <a id="events"></a> `events` | [`EventActionCreator`](EventActionCreator.md)\<`TAbi`, `TBytecode`, `TDeployedBytecode`, `TAddress`\> | Action creators for events. Used to create event filters in a type-safe way. **Example** `import { ERC20 } from '@tevm/contract' const token = ERC20.withAddress('0x2222222222222222222222222222222222222222') const filter = token.events.Transfer({ args: { from: '0x1111111111111111111111111111111111111111' } })` | [packages/contract/src/Contract.ts:120](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L120) |
| <a id="humanreadableabi"></a> `humanReadableAbi` | `HumanReadableAbi`\<`TAbi`\> | The human-readable ABI of the contract. **Example** `import { ERC20 } from '@tevm/contract' const signatures = ERC20.humanReadableAbi` | [packages/contract/src/Contract.ts:103](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L103) |
| <a id="name"></a> `name?` | `TName` | The name of the contract. If imported, this will match the name of the contract import. | [packages/contract/src/Contract.ts:108](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L108) |
| <a id="read"></a> `read` | [`ReadActionCreator`](ReadActionCreator.md)\<`HumanReadableAbi`\<`TAbi`\>, `TAddress`, `TCode`\> | Action creators for contract view and pure functions. **Example** `import { ERC20 } from '@tevm/contract' const token = ERC20.withAddress('0x2222222222222222222222222222222222222222') const balance = token.read.balanceOf('0x1111111111111111111111111111111111111111')` | [packages/contract/src/Contract.ts:132](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L132) |
| <a id="withaddress"></a> `withAddress` | \<`TNewAddress`\>(`address`) => `Contract`\<`TName`, `TAbi`, `TNewAddress`, `TBytecode`, `TDeployedBytecode`, `TCode`\> | Adds an address to the contract. All action creators will include the address property if added. This method returns a new contract; it does not modify the existing contract. **Example** `import { ERC20 } from '@tevm/contract' const token = ERC20.withAddress('0x2222222222222222222222222222222222222222')` | [packages/contract/src/Contract.ts:174](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L174) |
| <a id="withcode"></a> `withCode` | (`encodedBytecode`) => `Contract`\<`TName`, `TAbi`, `TAddress`, `TBytecode`, `TDeployedBytecode`, `Hex`\> | Returns a new contract with encoded creation bytecode for deployless calls. Start with an unbound contract. A viem call cannot combine `code` and `to`. Pass the request below to a viem public client's `call` method. **Example** `import { SimpleContract } from '@tevm/contract' import { encodeDeployData, encodeFunctionData } from 'viem' const code = encodeDeployData(SimpleContract.deploy(42n)) const action = SimpleContract.withCode(code).read.get() const request = { code: action.code, data: encodeFunctionData(action) }` | [packages/contract/src/Contract.ts:194](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L194) |
| <a id="write"></a> `write` | [`WriteActionCreator`](WriteActionCreator.md)\<`HumanReadableAbi`\<`TAbi`\>, `TAddress`, `TCode`\> | Action creators for contract payable and nonpayable functions. **Example** `import { ERC20 } from '@tevm/contract' const token = ERC20.withAddress('0x2222222222222222222222222222222222222222') const transfer = token.write.transfer('0x1111111111111111111111111111111111111111', 1000n)` | [packages/contract/src/Contract.ts:144](https://github.com/evmts/tevm/blob/main/packages/contract/src/Contract.ts#L144) |
