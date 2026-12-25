---
"@tevm/server": patch
---

Keep the HTTP connection open while the engine executes a request that takes longer than `requestTimeout`. The timeout left the socket's idle timer armed after the body arrived, so a slow request was dropped with a connection reset.
