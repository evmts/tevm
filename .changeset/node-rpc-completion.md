---
"@tevm/node": minor
---

Subscribe to `engine.events.on('rpcComplete', listener)` for backend latency and outcomes across `request()` and `rpc()` without recording payloads. Each request and response listener also receives an independent copy of its payload.
