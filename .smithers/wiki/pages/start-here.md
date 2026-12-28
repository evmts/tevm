# Start Here

TEVM (`tevm@2.0.0`) is the viem-compatible TypeScript Ethereum execution node and toolkit in the Tevm stack (alongside **Voltaire**, **Guillotine**, **guillotine-mini**, **ZEVM**, **tevm-effect**, **Stax**, and **Tevm Games**). It wraps **ZEVM** (`@evmts/zevm`, combining **Guillotine Mini** execution, **Voltaire** primitives/state, persistent `flat_lsm` full-client storage, and a consensus-verifying WASM light client) and is maintained publicly via **Smithers Cloud** CI at [smithers.sh/evmts/tevm](https://smithers.sh/evmts/tevm).

```mermaid
flowchart TD
  App["TypeScript / Viem App"] --> Facade["tevm facade"]
  Facade --> Client["@tevm/memory-client"]
  Client --> Actions["@tevm/actions (JSON-RPC)"]
  Actions --> Node["@tevm/node"]
  Node --> Zevm["@evmts/zevm (Zig N-API)"]
  Zevm --> G["guillotine-mini + voltaire"]
```

## Five-Minute Local Onboarding

Run the native checkout before bootstrap so pnpm links ZEVM's platform package from the pinned sibling workspace. Bootstrap needs `mise` on the host. It installs the pinned tools, the dependencies and the `smthrs` CLI that the Git hooks use.

```sh
node scripts/factory/checkout-native.mjs
node scripts/factory/bootstrap.mjs --install
pnpm factory:preflight
pnpm exec smthrs target //:zevm
pnpm exec smthrs target //factory:check
pnpm exec smthrs target //:mechanicalPrePush
uphill --compare HEAD --compact
```

Contributors automatically benefit from read-only hits against the shared Smithers Cloud object store (`https://build.smithers.sh`). Untrusted local and fork runs are encouraged and never poison the shared cache or skip maintainer merge gates.

## Attach Your Coding Agent via MCP

Every agent working on TEVM connects to the public authenticated Smithers Cloud MCP endpoint:

```sh
claude mcp add tevm --transport http https://smithers.sh/evmts/tevm/mcp
codex mcp add tevm --url https://smithers.sh/evmts/tevm/mcp
agy mcp add tevm --transport http https://smithers.sh/evmts/tevm/mcp
```

Use MCP tools to read the tree, inspect flows, open issues, draft TODOs, comment reproduction evidence, and post work links. See [[mcp-and-byoa]] and [[coding-factory]].

## Where to Go Next

- [[architecture]] for package ownership and boundaries
- [[zevm-native-engine]] for building and stamping the Zig native addon
- [[json-rpc-contract]] for wire format and error standards
- [[backpressure-and-uphill]] for the Lighthouse audit metrics
- [[release-and-docs-pipeline]] for how merges to `main` ship automatically
