---
"@tevm/server": patch
---

Skip every ECMAScript whitespace character between IPC JSON-RPC frames again. The incremental frame extractor skipped only space, tab, line feed, and carriage return, so a frame that followed a no-break space, a byte order mark, or U+2028 was buffered as an unterminated line and never dispatched.
