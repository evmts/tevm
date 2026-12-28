---
"@tevm/node": minor
"@tevm/errors": minor
---

Expose the shared BaseError constructor at `@tevm/errors/base` so the engine can start without viem. Defer loading the Hardhat console decoder until the first nonempty drain. Add opt-in synchronous native RPC dispatch for isolated in-memory test workers. The engine API remains asynchronous.
