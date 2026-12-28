---
"@tevm/cli": patch
---

Return the result of an editor script that succeeds but writes to stderr. Node warnings and `console.error` calls no longer turn a successful run into an error. The CLI prints that output to stderr. A script that writes only to stderr still fails.
