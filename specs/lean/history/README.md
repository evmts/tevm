# Install-free historical regressions

Run from the repository root:

```sh
node --test scripts/factory/historical-docs.test.mjs scripts/factory/historical-candidate.test.mjs packages/errors/test/historicalGraph.test.mjs packages/server/test/historicalStreams.test.mjs
node --test sites/core/scripts/verify-samples.test.mjs
node --test specs/lean/history/differential.test.mjs specs/lean/history/framing.test.mjs specs/lean/history/audit.test.mjs
```

Declared targets: `//factory:historicalRuntimeTest`, `//factory:changesetCandidateTest`,
`//factory:llmsTxtLint`, and `//specs/lean:history`. The existing core-site test target
already selects `verify-samples.test.mjs`. No new runtime export or dependency is added.

`Historical.lean` proves nine model properties: explicit details take precedence,
empty native messages fall back to their error type, documentation origins survive
arbitrary wrapper depths, a missing origin inherits the first wrapper link, fenced payload is retained, outside imports are removed,
balanced fences restore state, candidate validation composes, and an appended bad
dependency rejects the candidate. Its 256 output records are checked against three
production entry points. These proofs do not establish JavaScript/model equivalence,
general Markdown parsing, bigint graph serialization, or release correctness.

The framing suite elaborates the unchanged initial Framing namespace from
`../host/HostSpec.lean`, including its chunk-equivalence proofs. It appends the small
`FramingMain.lean` JSON oracle and compares 256 generated traces with production.
Isolation permits testing that namespace without unrelated semver helpers that need
a newer Lean release. Oracle chunks contain complete Unicode scalar values; the JS
stream suite separately exercises split UTF-16 surrogate pairs. A lone surrogate costs three bytes until a following low surrogate completes the pair. Neither suite proves
the production UTF-8 byte counter or allocation/performance bounds.

Historical revisions are recorded beside the tests. Stress tests use generous timeouts and exact output/operation assertions;
they are not statistical performance benchmarks. The HTTP test covers actual incoming
streams through the production body reader, not a complete native TEVM RPC server.

Validated with repository-pinned Node 24.22.3 and Lean 4.35.0. The complete existing HostSpec.lean also elaborates
under Lean 4.35.0. Whole-workspace typechecks, factory lints and native e2e remain
parent gates.

ByteCount.lean proves the incremental byte count under the assumption that each
UTF-16 code unit belongs to one of five classes. Combining two chunks subtracts
two bytes precisely when a high surrogate meets a low surrogate. The proof
models arithmetic over natural numbers. The test compares all 625 four-unit
class sequences with Node and the production stream reader at all eight split
patterns, including empty pushes and a reset after each frame. It observes
framing boundaries and byte counts without requiring syntactically valid JSON.

The audit asks Lean for transitive dependencies of thirteen new theorems and five
existing framing theorems. It rejects anything beyond `propext`, `Classical.choice`
and `Quot.sound`, including `sorryAx` and native-decision axioms.
