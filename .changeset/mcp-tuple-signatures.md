---
"@tevm/mcp": patch
---

Accept function signatures whose parameters contain an unnamed tuple, a tuple array or a tuple followed by another parameter, such as `swap((address,uint256),uint256)`. Reject text after the parameter list that no space separates.

Compare storage values in state diffs by value, so a node that returns `0x0` for an empty slot does not report a change.
