---
name: tevm-evm
description: Use the @tevm/mcp server to fork EVM chains, impersonate accounts, fund ERC-20 balances, simulate transaction bundles, trace calls, and compile Solidity or Foundry projects in an isolated local EVM. Use when a task asks to test, debug, exploit-check, or preview on-chain behavior without a real transaction.
---

# Tevm EVM sandbox

`@tevm/mcp` gives you an isolated in-process EVM per session. Nothing you do reaches a real chain.

## Install

The npm registry currently lists only a placeholder for `@tevm/mcp`.
Follow the [contributor quick start](https://github.com/evmts/tevm/blob/main/CONTRIBUTING.md#quick-start)
to install the workspace and check out the sibling repositories. Build the
[native ZEVM addon](https://github.com/evmts/tevm/blob/main/docs/native-engine-migration.md#native-development)
before starting a session. Then run these commands from the Tevm repository root.

```sh
pnpm --filter @tevm/mcp build
node -p "require('node:path').resolve('packages/mcp/dist/cli.js')"
```

Use the absolute path printed by the second command in place of
`/absolute/path/to/tevm/packages/mcp/dist/cli.js` in the examples below.

| Agent | Setup |
| --- | --- |
| Claude Code | `claude mcp add tevm -- node "/absolute/path/to/tevm/packages/mcp/dist/cli.js"`, then copy this file to `.claude/skills/tevm-evm/SKILL.md` |
| Codex       | `codex mcp add tevm -- node "/absolute/path/to/tevm/packages/mcp/dist/cli.js"`, then reference this file from `AGENTS.md` |
| Cursor      | Add `{"mcpServers":{"tevm":{"command":"node","args":["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]}}}` to `.cursor/mcp.json`; add this file as a project rule |
| Antigravity | Add the same `mcpServers` block to `~/.gemini/antigravity/mcp_config.json`; add this file to the workspace skills |

## Rules

1. Create a session first: `evm_create_session` (empty chain) or `evm_fork_chain` (`url`, optional `blockNumber`). Pass the returned `handle` as `session` to every other tool.
2. Pin `blockNumber` when forking so repeated reads are stable.
3. Writes (`evm_send_transaction`, `evm_deploy_contract`) enter the txpool. Call `evm_mine` before reading their effects.
4. Large integers are base-10 strings (`"1000000"`). Bytes are `0x` hex.
5. Call contracts with one `signature` such as `"balanceOf(address) view returns (uint256)"`, or an `abi` plus `functionName`.
6. Take `evm_snapshot` before each experiment and `evm_revert` after it. Reverting consumes that snapshot and every newer one; snapshot again to branch again. A session keeps at most 64 snapshots and evicts the oldest when full, and `evm_deal_erc20`, `evm_simulate_bundle`, and replayed traces use internal snapshots, so keep fewer than 64 live.
7. Close sessions with `evm_close_session` when done. Idle sessions expire after 30 minutes.

## Fork, snapshot, impersonate, deal, simulate, trace, revert

```text
evm_fork_chain        { url, blockNumber }                      -> session
evm_snapshot          { session }                               -> snapshotId
evm_impersonate       { session, address: whaleOrOwner }        -> impersonating: true
evm_deal_erc20        { session, token, holder, amount }        -> storageKey, balance
evm_simulate_bundle   { session, calls: [ {from, to, signature, args}, ... ] }
                      -> per-call status, gasUsed, decodedOutput or revertReason, assetChanges, netAssetChanges
evm_trace_call        { session, address, signature, args, from, tracer: "callTracer" }
                      -> call tree with nested calls and logs
evm_trace_call        { ..., tracer: "prestateTracer", diffMode: true }
                      -> pre and post state of every changed account
evm_revert            { session, snapshotId }                   -> reverted: true
```

`evm_simulate_bundle` never changes the session. Use it to preview an attack, a governance action, or a migration, then commit the winning sequence with `evm_send_transaction` and `evm_mine`. Replays are fee-free, so a sender with no ETH works.

`assetChanges` and `netAssetChanges` count only top-level ETH `value` and ERC-20 `Transfer` logs. They omit gas, internal ETH transfers (WETH `withdraw`, refunds), and NFTs; use `logs` or `prestateTracer` with `diffMode` for those.

`evm_deal_erc20` discovers the balance slot itself. If it reports that no slot was found, pass `slot` (the base slot of the balances mapping). It does not change `totalSupply` and cannot fund rebasing tokens.

## Debugging a failure

- `evm_call_contract` and `evm_send_transaction` throw the decoded reason: `Error(string)`, `Panic(uint256)`, or an ABI custom error when you pass the `abi`.
- `evm_trace_call` never throws on a revert. It returns `failed: true`, `revertReason`, and the trace. Use the default `structLogger` for opcode steps (bounded by `maxSteps`), `callTracer` for which contract called which, and `prestateTracer` with `diffMode` for storage writes.
- If the result has `source: "snapshotReplay"`, the engine lacked that tracer for `debug_traceCall`, so the call was mined fee-free inside a reverted snapshot. Results are equivalent but run in the next block. A tool error saying a snapshot could not be restored means the session may have changed; create a new session.

## Compiling

- One file: `evm_compile_solidity { source, contractName }`.
- Several files: `{ sources: { "src/A.sol": "...", "src/B.sol": "..." }, contractName: "src/A.sol:A" }`.
- A Foundry project on disk: add `projectRoot: "/abs/path"`. It must be inside the directory the server was started from. `lib/<name>` auto-remappings, `[profile.default]` remappings in `foundry.toml`, and `remappings.txt` apply; extra `remappings` can be passed. Only `.sol` files inside `projectRoot` can be imported.
- Deploy with `evm_deploy_contract { session, bytecode, abi, args }`, then `evm_mine`.
