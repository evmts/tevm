---
"@tevm/node": minor
"@tevm/memory-client": patch
"tevm": patch
---

Pin a historical fork with `fork.blockHash`. Native and Wasm engines now confirm the requested hash before accepting calls, and reject unconfirmed pins on older backends. Set the hash when creating an engine, before passing that engine to a memory client.
