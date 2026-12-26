**@tevm/predeploys**

***

# @tevm/predeploys

`definePredeploy` validates a contract's address and runtime bytecode. You can
prepare a predeploy offline before installing it in native ZEVM state.

From a consuming package in the TEVM workspace, install both local packages
and build their JavaScript entry points and dependencies.

```sh
pnpm add '@tevm/predeploys@workspace:^' '@tevm/contract@workspace:^'
pnpm --filter '@tevm/predeploys...' build:dist
```

Pass an addressed contract with nonempty, whole-byte hex `deployedBytecode`.
The helper preserves the original contract and returns the checksummed address
through `predeploy()`.

```js
import { createContract } from '@tevm/contract'
import { definePredeploy } from '@tevm/predeploys'

const contract = createContract({
  name: 'Answer',
  humanReadableAbi: ['function answer() pure returns (uint256)'],
  address: '0x0000000000000000000000000000000000000123',
  bytecode: '0x600a600c600039600a6000f3602a60005260206000f3',
  deployedBytecode: '0x602a60005260206000f3',
})
const definition = definePredeploy(contract)
console.log(definition.predeploy().address) // 0x0000000000000000000000000000000000000123
console.log(definition.contract === contract) // true
```

To install the code, pass `definition.predeploy().address` as `address` and
`definition.contract.deployedBytecode` as `deployedBytecode` to the memory
client's `tevmSetAccount` action. JavaScript precompile callbacks are no longer
supported. Custom native precompiles belong in Guillotine Mini or Voltaire.
