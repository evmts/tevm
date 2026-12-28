---
"@tevm/server": patch
---

Keep HTTP connections open during slow RPCs, handle large body timeouts and send queued IPC replies after clients finish writing. Consumers can use the server types without installing Express or Next.js.
