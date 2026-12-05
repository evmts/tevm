---
"@tevm/actions": major
"@tevm/cli": major
"@tevm/common": major
"@tevm/contract": major
"@tevm/errors": major
"@tevm/http-client": major
"@tevm/jsonrpc": major
"@tevm/mcp": major
"@tevm/memory-client": major
"@tevm/node": major
"@tevm/predeploys": major
"@tevm/server": major
"@tevm/tsconfig": major
"@tevm/tsupconfig": major
"@tevm/utils": major
"@tevm/viem": major
"tevm": major
---

TEVM 2.0 uses the native ZEVM engine on Node.js and the WebAssembly engine in browsers. Use the migration guide to update mining, fork, state and tracing options and replace EthereumJS internals with ZEVM events and JSON-RPC.

The core facade drops its Solidity compiler and bundler dependencies and removes the corresponding entry points. Install the standalone Solidity tools as project devDependencies. The CLI's compile and generate commands resolve their build tools from the target project.

<!-- Cut 2.0.0 after all four v2 tracks merge. The integration commit must include the 17 public versions, JSR metadata and changelogs, evals/package.json, sites/core release and sample updates, and the regenerated pnpm-lock.yaml together. See .changeset/README.md. -->
