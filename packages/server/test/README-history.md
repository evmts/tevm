# Historical runtime checks

Run `node packages/server/test/runHistoricalRuntime.mjs` from the workspace root after installing the dependencies. The lean-fuzz verification gate runs the same command. Use the Node version from `.nvmrc` and the Lean version from `specs/lean/host/lean-toolchain`.

The regression cases exercise the source entry points with controlled backends. Six assertions failed when the original mixed-batch connection was restored. They check native number tokens before and after host subscription handling, including error data, exponent notation and IDs outside the safe integer range. Host subscription validation and duplicate-key behavior retain their existing semantics.

`runtime-history.json` maps revisions to test cases, modeled properties and remaining gaps.

Lean models prove abstract source-token selection, positional aggregation, retry/cache policy and poller bounds, plus prior lifecycle/guard/repair decisions. Production differential vectors are finite, not universal refinement. Stress tests are bounded hang/workload gates, not statistical performance regressions. Real local HTTP/IPC sockets exercise host code with controlled backends; real addon/WASM consensus execution remains unverified.
