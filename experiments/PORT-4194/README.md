# PORT-4194: predeploys that match a real deployment

Experiment only. It changes no published package.

## The job

A developer testing a contract needs the chain's system contracts at their fixed addresses, behaving as they do on that chain.

Today `definePredeploy` checks an address and runtime code, and the README tells the developer to pass that code to `tevmSetAccount`. The constructor never runs. Immutables stay zero, constructor storage is empty and child contracts do not exist. Nothing reports this: in the fixture system `fee(10000)` returns `0` where a real deployment returns `250`.

`definePredeploy` still works for contracts whose constructor has no effect. A test covers that case.

## What was compared

| Approach | Files |
| --- | --- |
| Today: `definePredeploy` + `tevmSetAccount` | the repository's own sources, bundled by `src/loadOriginal.mjs` |
| Best improvement: run each constructor at its address inside the user's node | `src/installPredeploy.mjs`, `src/constructAt.mjs` |
| Different approach: compile the whole system once into a state image, then load it anywhere | `src/compileSystem.mjs`, `src/prepareImage.mjs` |

The image compiler also:

- finds the construction order itself and reports cycles;
- refuses constructors whose result would be wrong or would change between runs, such as ones that read `block.timestamp` or their own code size;
- ties an image to its chain ID if a constructor read it;
- produces one file that loads into native and WASM nodes.

Images carry a SHA-256 digest. It detects damage. It is not a signature.

## Run it

Install the dependencies in this directory. `TEVM_REPO` defaults to the repository root and needs only the sources.

```sh
npm install --ignore-scripts
node demo.mjs
node --test test/*.test.mjs
RUNS=30 node bench.mjs
```

## Results

Correctness is checked against ordinary deployment transactions that land on the same addresses. Code, nonces, balances and storage of all seven accounts are compared.

| | Today | Improved stack | Image |
| --- | --- | --- | --- |
| Equals a real deployment | no | yes | yes |
| Bridge deposit succeeds | 0 of 180 | 180 of 180 | 180 of 180 |

Median milliseconds from no node to a node holding the system (Node 22.24.0, Linux x64, shared 4-core machine; 30 native and 15 WASM runs per cell):

| Case | Empty node | Today (wrong) | Improved stack | Improved, one node rolled back | Existing `loadState` | Image | Compile image once |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 6 contracts, native | 0.30 | 1.25 | 8.20 | 0.23 | 0.90 | 0.96 | 49 |
| 24 contracts, native | 0.34 | 2.46 | 21.1 | 0.23 | 1.47 | 1.59 | 150 |
| 96 contracts, native | 0.41 | 9.48 | 123 | 0.25 | 3.61 | 3.86 | 583 |
| 6 + 1,000-round constructor, native | 0.27 | 0.88 | 13.5 | 0.16 | 0.76 | 0.91 | 520 |
| 6 contracts, WASM | 1.51 | 2.76 | 6.21 | 0.11 | 3.10 | 3.31 | 63 |
| 24 contracts, WASM | 1.51 | 2.88 | 19.5 | 0.09 | 2.38 | 3.67 | 175 |
| 96 contracts, WASM | 2.51 | 7.69 | 65.3 | 0.13 | 6.16 | 10.8 | 704 |
| 6 + 1,000-round constructor, WASM | 1.68 | 2.38 | 18.0 | 0.10 | 7.35 | 2.36 | 619 |

Other workers were using the machine, so treat small differences as noise.

- The correctness gain comes from running constructors. The improved stack gets all of it.
- The image is faster only when tests use many fresh nodes. With 24 contracts it saves about 19 ms per node and repays its compile time after about 8 nodes.
- Reusing one node with `evm_snapshot` and `evm_revert` is faster than an image.
- `anvil_loadState` is as fast as an image, but it erases every account the state does not mention, including funded development accounts. A test shows this.

## Decision: EXPERIMENT

Add the constructor-running installer to the current stack first. Keep images as an opt-in experiment.

Switch the default to images only if all of these hold for a real rollup's published set of at least 20 predeploys:

1. Every accepted contract equals that chain's genesis byte for byte, apart from documented differences.
2. The compiler refuses at most 5% of the contracts.
3. In a real test suite, images save at least 1 second and at least 10% of wall time compared with the improved stack using rollback inside each worker.

If any one fails, stay with the improved stack.

## Limits

- The creation code sits at the target address while the constructor runs. A real `CREATE` has no code there. The image compiler refuses constructors that could notice. `installPredeploy` skips this check by default to stay fast, so such a constructor gives a wrong result; pass `audit: true` to `constructAt` for the evidence.
- `@evmts/zevm@0.2.0` limits a trace to 32 MiB. Longer constructors are refused with `AUDIT_LIMIT`: 1,000 hash rounds pass, 20,000 do not. An engine method that creates a contract at a chosen address should remove both limits.
- The node accepts at most 256 requests in a batch, so large images are sent in several batches queued together. If one is rejected, the rollback also undoes other callers' requests queued behind the installation.
- `installPredeploy` takes a snapshot and rolls back inside the user's node, even when it succeeds. Do not send other requests to that node until it finishes. The image compiler uses a separate node.
- Initialization that happens in later transactions, after the constructor, is not modeled.
- The fixtures are synthetic. No real rollup's contracts, fork, browser or operating system other than Linux x64 was tested. WASM ran in Node.
