**@tevm/mcp**

***

# @tevm/mcp

Give an AI agent an isolated, in-process EVM through the Model Context Protocol. The server can fork a public chain, compile single files or Foundry projects, deploy and call contracts, impersonate any address, fund ERC-20 balances, branch state with snapshots, simulate transaction bundles without side effects, and return bounded execution traces. Each session owns a native ZEVM node using Voltaire state and Guillotine Mini execution; no external node process or container is needed.

## Install and run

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

The server uses standard input and output. Standard output is reserved for MCP messages.

## One-line setup

| Agent       | Command or file                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | `claude mcp add tevm -- node "/absolute/path/to/tevm/packages/mcp/dist/cli.js"`                                                                  |
| Codex       | `codex mcp add tevm -- node "/absolute/path/to/tevm/packages/mcp/dist/cli.js"`                                                                   |
| Cursor      | `.cursor/mcp.json`: `{"mcpServers":{"tevm":{"command":"node","args":["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]}}}`                      |
| Antigravity | `~/.gemini/antigravity/mcp_config.json`: `{"mcpServers":{"tevm":{"command":"node","args":["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]}}}` |

Copy [`SKILL.md`](_media/SKILL.md) into the agent's skills directory (for example `.claude/skills/tevm-evm/SKILL.md`) so the agent knows the fork, snapshot, impersonate, deal, simulate, trace, and revert workflow.

## Claude Code

Add this project-level `.mcp.json`:

```json
{
	"mcpServers": {
		"tevm": {
			"command": "node",
			"args": ["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]
		}
	}
}
```

## Codex

Add this block to `~/.codex/config.toml`:

```toml
[mcp_servers.tevm]
command = "node"
args = ["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]
```

## Generic MCP client

Use this stdio server configuration:

```json
{
	"name": "tevm",
	"transport": "stdio",
	"command": "node",
	"args": ["/absolute/path/to/tevm/packages/mcp/dist/cli.js"]
}
```

With the JavaScript MCP SDK:

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const client = new Client({ name: 'agent', version: '1.0.0' })
await client.connect(
	new StdioClientTransport({
		command: 'node',
		args: ['/absolute/path/to/tevm/packages/mcp/dist/cli.js'],
	}),
)
```

## Session model

State is explicit and isolated. Call `evm_create_session` for a local EVM or `evm_fork_chain` for forked state, then pass the returned `session` handle to every stateful tool.

A session lives in the MCP server process and expires after 30 minutes without a tool call. Each successful lookup refreshes that idle lifetime. The default limit is 32 live sessions. When a custom `idleTtlMs` extends beyond the JavaScript Date range, the returned `expiresAt` is capped at the latest ISO date. A process restart discards all sessions. Call `evm_close_session` as soon as a session is no longer useful.

This design prevents unrelated agents and tasks from sharing one implicit mutable chain.

## Tools

| Tool                          | Use it when                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `evm_create_session`          | A clean local chain is enough                                                 |
| `evm_fork_chain`              | Real mainnet, Optimism, or Base state is needed                               |
| `evm_close_session`           | A session can be discarded                                                    |
| `evm_compile_solidity`        | The input is a Solidity snippet, a set of files, or a Foundry project         |
| `evm_deploy_contract`         | Bytecode or source must become a running contract                             |
| `evm_call_contract`           | Reading a contract without changing state                                     |
| `evm_send_transaction`        | Running a write and placing it in the txpool                                  |
| `evm_get_account`             | Reading balance, nonce, code, or an exact storage slot                        |
| `evm_set_account`             | Directly changing balance, nonce, code, or storage                            |
| `evm_mine`                    | Committing pending writes or advancing blocks and time                        |
| `evm_get_block`               | Inspecting block data                                                         |
| `evm_get_transaction_receipt` | Inspecting a mined transaction result                                         |
| `evm_get_txpool`              | Inspecting pending and queued transactions                                    |
| `evm_trace_call`              | Understanding opcode flow, the call tree, touched state, or gas use           |
| `evm_impersonate`             | Sending as a whale, DAO, multisig, or protocol owner without its key          |
| `evm_snapshot`                | Saving state before a hypothesis, exploit, or fix                             |
| `evm_revert`                  | Restoring a snapshot instead of re-forking                                    |
| `evm_deal_erc20`              | An account needs an ERC-20 balance                                            |
| `evm_simulate_bundle`         | Previewing ordered calls, their receipts, and asset changes, side-effect free |

Integers that may exceed JSON precision use base-10 strings. Byte data uses even-length `0x` hex strings. Contract calls accept either a JSON ABI plus `functionName`, or one human-readable signature such as `balanceOf(address) view returns (uint256)`.

`evm_send_transaction` and `evm_deploy_contract` put transactions in the session txpool. Call `evm_mine` to commit them. Submission returns a transaction hash and gas estimate (deployment returns its gas limit and predicted address). Read the mined receipt for status, actual gas use, logs, and confirmed creation. Read-only calls execute once and return decoded and raw output.

`evm_trace_call` defaults to at most 200 opcode steps and accepts up to 2,000. When a trace is longer, it keeps the first 70 percent and final 30 percent, reports the omitted middle count, and preserves failure status, gas use, and return data.

`evm_trace_call` accepts `tracer: 'structLogger' | 'callTracer' | 'prestateTracer'` (default `structLogger`) and `diffMode` for the prestate tracer. When the engine's `debug_traceCall` does not support the requested tracer, the tool mines the call inside a snapshot, traces it with `debug_traceTransaction` or reads the touched accounts, and reverts the snapshot. The result then has `source: 'snapshotReplay'` and a `diagnostic` explaining the fallback. The fallback runs only when the engine answers `Invalid params` for the tracer while `eth_call` accepts the same call; other engine errors are returned as tool errors. If the replay itself fails, the tool returns `supported: false` with a diagnostic instead of an error. If the snapshot cannot be restored afterward, the tool fails, because the session state may have changed.

`evm_trace_call` returns traces for EVM execution failures; invalid parameters and transport failures still surface as tool errors. A revert or an out-of-gas returns `failed: true` alongside `errors`, a decoded `revertReason` when the payload is a standard or ABI-declared error, and the steps that ran, because a failing call is the case worth tracing. The other tools surface a failure as an MCP tool error.

## Agent cheatcodes

`evm_snapshot` returns a `snapshotId`. `evm_revert` restores it, including blocks, the txpool, and impersonation. Reverting consumes that snapshot and every snapshot taken after it, so take a new snapshot to branch again.

ZEVM keeps at most 64 snapshots per session and evicts the oldest when a new one is taken. `evm_deal_erc20`, `evm_simulate_bundle`, and replayed traces take and release internal snapshots, so each of them can evict your oldest snapshot when you already hold 64. An evicted id makes `evm_revert` return `reverted: false`. Keep fewer than 64 live snapshots.

`evm_impersonate` with `action: 'start'` lets `eth_sendTransaction` use the address as sender; `action: 'stop'` ends it.

`evm_deal_erc20` finds the storage key behind `balanceOf(holder)`: first keys reported by `eth_createAccessList`, then Solidity and Vyper mapping slots 0 through 20, followed by Solady and OpenZeppelin v5 ERC-7201 layouts. It verifies each candidate with state overrides or temporary storage writes that it rolls back before writing the balance. Pass `slot` with the mapping's base slot to skip discovery. When the numeric holder address equals the mapping slot, both layouts produce the same key and the result omits `layout`. `amount` must be a uint256. If the final write does not read back through `balanceOf`, the previous storage word is restored before the error is returned. `totalSupply` is not changed, and tokens that compute balances (rebasing tokens, for example) are not supported.

`evm_simulate_bundle` runs up to 50 calls, each mined in its own block from an impersonated sender (default: the first developer account). It sets pending transactions aside, returns each receipt status, gas used, logs, decoded output or revert reason, and `assetChanges`, then reverts the session to its exact prior state. Set `stopOnRevert` to stop at the first failure.

Replays are fee-free, like `eth_call`: the sender is credited `gas * gasPrice` inside the snapshot, and after mining the fee is refunded and the coinbase priority fee removed. Senders without ETH can therefore be simulated and traced, and balances change only through value transfers and contract effects.

`assetChanges` and `netAssetChanges` cover two sources only: the top-level ETH `value` of each successful call, and ERC-20 `Transfer` logs (three topics). They omit gas fees, internal ETH transfers (for example WETH `withdraw` or router refunds), and ERC-721 or ERC-1155 transfers. Read `logs`, or trace with `prestateTracer` and `diffMode`, for those.

## Multi-file and Foundry compilation

`evm_compile_solidity` still accepts `{ source, contractName? }`. Without a name, it chooses the alphabetically first contract with deployable bytecode in the primary source file. Interfaces, abstract contracts and contracts requiring library linking are skipped. For more files, pass `sources` keyed by source path; select a contract with `Name` or `path/File.sol:Name`. Pass an absolute `projectRoot` to resolve other imports from disk.

`projectRoot` must be inside an allowed root. The default allowed root is the server's working directory (`process.cwd()`), so start the server from your project. Embedders pass `allowedProjectRoots` to `createMcpServer`, `startMcpServer`, `executeTool`, or `compileSolidity`. A `projectRoot` such as `/` or a home directory is refused.

Remappings come from Foundry's automatic `lib/<name>` remappings (`<name>/=lib/<name>/src/` when `src/` exists, else `<name>/=lib/<name>/`), then the `[profile.default]` `remappings` in `foundry.toml`, then `remappings.txt`, then the `remappings` argument. Later entries win for the same prefix. Other profiles are ignored.

Only `.sol` files are imported. Imports resolve at the project root, then under `node_modules`. Paths that leave `projectRoot`, including through symlinks or remappings, are rejected, and so are `foundry.toml`, `remappings.txt`, and `lib/` entries that symlink outside it. In a pnpm workspace package, `node_modules/<pkg>` usually symlinks to the workspace store outside `projectRoot`; set `projectRoot` to the workspace root or vendor the files under `lib/`.

```json
{
	"projectRoot": "/work/my-protocol",
	"sources": {
		"src/Vault.sol": "pragma solidity ^0.8.20; import \"@openzeppelin/contracts/token/ERC20/ERC20.sol\"; import \"./Math.sol\"; contract Vault {}",
		"src/Math.sol": "pragma solidity ^0.8.20; library VaultMath {}"
	},
	"contractName": "src/Vault.sol:Vault",
	"remappings": ["@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"]
}
```

The bundled compiler is solc 0.8.39, so sources need a compatible `pragma`.

## Minimal agent flow

1. Call `evm_create_session`.
2. Call `evm_compile_solidity` with a source snippet.
3. Call `evm_deploy_contract` with the returned ABI and bytecode.
4. Call `evm_mine`.
5. Call `evm_call_contract` with the created address and a signature.
6. Call `evm_close_session`.

Fork URLs are provided by the caller. Public endpoints work without an API key, while private endpoints can be used when their historical range or rate limits are preferable.

Forking imports upstream account, code, and storage state into a new local chain. ZEVM 0.2.0 and later preserve the pinned fork block number. Older 0.1.0 engines start at zero. Upstream block history is not imported. Supply a block number for stable upstream reads.
