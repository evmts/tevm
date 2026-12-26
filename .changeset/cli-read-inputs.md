---
"@tevm/cli": patch
---

Report a missing required option when a direct run of a read command omits what to query. `estimate-gas`, `get-bytecode`, `get-storage-at`, `get-transaction`, the ENS commands, the event filter commands, `action get-balance`, `action create-access-list` and `action simulate-calls` previously queried a placeholder address, hash, name, slot or call bundle and reported success. The interactive editor still starts from those placeholders. Validate required inputs before connecting to the RPC endpoint or initializing a local client.
