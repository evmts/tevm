# Historical actions verification

From repository root, with Node 24 and the normal workspace dependencies available:

```sh
node --test packages/actions/test/historical/actions.node.mjs
node packages/actions/test/historical/mutations.mjs
(cd specs/lean/engine && lean -DwarningAsError=true ../../../packages/actions/test/historical/Actions.lean)
# Optional provenance check with archived Git patches:
node packages/actions/test/historical/verify-diffs.mjs actions-patches
```

The suite runs with the workspace dependencies. The mutation command changes module text in memory.

Vitest discovers the standalone suite through `src/historicalActions.spec.ts`. Its subprocess has its own coverage counters. The package declares `test/historical/**` as test inputs. The Lean gate also checks the action model.

The suite exercises actual production actions through strict recording transports, a labeled state/storage reference model, and a real loopback HTTP JSON-RPC fixture. It does not execute an EVM or claim native E2E. Existing native suites remain necessary. Seed is fixed to `0x2165`; independent BigInt oracles, packed-mask controls, paired failure assertions and in-memory mutants check sensitivity.

Six old modules at revision `87b591812305fa11c31947ca27ee320bb814c4db` were reconstructed from the supplied diff and verified against before/after index blob IDs. `replay-manifest.json` retains full blob identities; the loader verifies old fixture bytes before relocating imports in memory. Set `TEVM_ACTIONS_VERIFY_SNAPSHOT=1` for the independent Node command to also verify that current sources match the selected post-fix snapshot. Normal CI allows future production changes and checks behavior instead of freezing source hashes.

`replay.node.mjs` runs selected-module pre/post negative controls for transfer classification, topic canonicality, malformed ABI output and halted balance-slot discovery. Unchanged dependencies resolve to current production modules, so this is not a complete historical checkout. `fragments.node.mjs` executes complete original old/new expressions or branches extracted from five retired-handler diffs (topics, storage reads, automine policy, nonce allocation and async serialization). `retired-fragments.json` retains original text and compressed source-patch SHA-256s. Fragment checks do not cover their missing surrounding handlers, VM, receipt matching or native node. Other mappings remain semantic subsets of current behavior.

Lean proves abstract complementary-probe, padding-width, cleanup-error, gas-composition, log-partition, nonce-bound/minimality, byte-value and null-topic-position invariants. It does not prove JavaScript refinement, backend/EVM semantics, arbitrary ERC-20 correctness, or native snapshot isolation.
