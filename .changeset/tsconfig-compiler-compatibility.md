---
"@tevm/tsconfig": patch
---

Restore TypeScript 5.9 compatibility by removing the TypeScript 6-only deprecation suppression. TypeScript 6 projects using deprecated compiler options may now see diagnostics for those options.
