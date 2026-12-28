---
"@tevm/mcp": minor
---

Explain why a transaction reverted and export it as an offline replay. `evm_explain_revert` runs a mined transaction locally, compares it with the receipt, and returns the first failing contract, the decoded error and tested changes. `evm_export_replay` saves a JSON or self-contained HTML replay, and `evm_run_replay` checks it without a network. The `tevm-mcp explain` and `tevm-mcp replay` commands do the same from a terminal. Tool definitions now include MCP annotations, and `--tools replay` offers only the revert tools. The state comes from the endpoint's own transaction trace when it offers one, and Polygon and Arbitrum gas prices are applied. Errors of unverified contracts are named from Sourcify's public signature list and labeled that way.
