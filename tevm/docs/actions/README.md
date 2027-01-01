**tevm/actions**

***

This reference lists the exports of `tevm/actions` in the Tevm 2.x workspace. Older links to handler and JSON-RPC procedure pages may still resolve. If you followed one of those links, check the version of Tevm installed in your project before migrating to the helpers below.

In `MineParams`, `blocks` sets the number of blocks to mine and `interval` requests the spacing between block timestamps in seconds. Use `blocks` in place of the former `blockCount` field. `DeployParams` requires creation bytecode in `bytecode` and has no `salt` field. Neither type takes type arguments.

## Type Aliases

- [AssetChange](type-aliases/AssetChange.md)
- [BoundTevmContract](type-aliases/BoundTevmContract.md)
- [BoundTevmDeal](type-aliases/BoundTevmDeal.md)
- [CallParams](type-aliases/CallParams.md)
- [CallResult](type-aliases/CallResult.md)
- [DealParams](type-aliases/DealParams.md)
- [DeployParams](type-aliases/DeployParams.md)
- [Erc20DealParams](type-aliases/Erc20DealParams.md)
- [Erc20DealResult](type-aliases/Erc20DealResult.md)
- [GetAccountParams](type-aliases/GetAccountParams.md)
- [GetAccountResult](type-aliases/GetAccountResult.md)
- [MineParams](type-aliases/MineParams.md)
- [NativeDealParams](type-aliases/NativeDealParams.md)
- [RpcClient](type-aliases/RpcClient.md)
- [SetAccountParams](type-aliases/SetAccountParams.md)
- [SimulateCall](type-aliases/SimulateCall.md)
- [SimulateCallResult](type-aliases/SimulateCallResult.md)
- [SimulateInspection](type-aliases/SimulateInspection.md)
- [SimulateLog](type-aliases/SimulateLog.md)
- [SimulateParams](type-aliases/SimulateParams.md)
- [SimulateResult](type-aliases/SimulateResult.md)
- [SimulateRevert](type-aliases/SimulateRevert.md)
- [TevmContract](type-aliases/TevmContract.md)

## Functions

- [tevmCall](functions/tevmCall.md)
- [tevmContract](functions/tevmContract.md)
- [tevmDeal](functions/tevmDeal.md)
- [tevmDeploy](functions/tevmDeploy.md)
- [tevmDumpState](functions/tevmDumpState.md)
- [tevmGetAccount](functions/tevmGetAccount.md)
- [tevmLoadState](functions/tevmLoadState.md)
- [tevmMine](functions/tevmMine.md)
- [tevmSetAccount](functions/tevmSetAccount.md)
- [tevmSimulate](functions/tevmSimulate.md)
