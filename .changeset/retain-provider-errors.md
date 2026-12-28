---
"@tevm/jsonrpc": patch
---

Preserve provider error codes, messages and diagnostic data through viem custom transports. Return a null result when a successful request resolves undefined so the serialized response retains its result field.
