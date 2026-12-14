---
"@tevm/mcp": patch
---

Serialize complete tool calls per session so temporary state stays private and snapshot restoration cannot erase concurrent writes. Drain accepted calls before closing and expire only idle sessions.
