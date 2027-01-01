# PORT-4013: cold forks in a few round trips

**Experiment, not shipped behavior.** Nothing in `packages/` or `tevm/` imports this directory.

## The job

Someone opens a page or starts a test, forks mainnet, and asks one question: what is this wallet worth, or what
happens if I sign this swap? Today the engine stops at every missing account, contract, and storage slot and
makes one HTTP request for it. A 40-token portfolio is 227 requests in sequence, so the wait is 227 round trips.

## The idea

`createSpeculativeForkBackend` is a `ZevmBackend`, passed to the existing `createZevmEngine({ backend })`.

1. The engine tries the call without touching the network. If nothing is missing, that is the answer.
2. Otherwise `scout.mjs`, a small speculative EVM, runs the same call. An unread value becomes *unknown* and
   execution continues past it, so one pass finds every key whose address is computable. The number of rounds is the
   depth of the dependency chain, not the number of keys.
3. The first batch also asks the upstream for `eth_createAccessList`. That covers calls the upstream can see. The
   scout covers what it cannot: contracts deployed and state edited on the fork.
4. ZEVM then runs the call. It still requests every key it needs, so a wrong guess wastes a read and never changes
   a result.

`backend.profile()` returns the keys that were read. Passing it as `warm` loads them all in the first round trip.

## Run it

`@tevm/node` must be built (`pnpm build:dist`), or set `TEVM_HOST` to a bundled copy of `packages/node/src/index.js`.

```sh
node --test test/speculative-fork.test.mjs
node bench.mjs --rtt 50 --jitter 20 --rounds 3
PORT4013_CHROMIUM=/path/to/chrome node demo/run.mjs --check   # needs bun
node demo/run.mjs                                             # prints a URL to open
```

The upstream is a second ZEVM node in its own process, holding the contracts in `contracts/Workloads.sol`, with
injected latency. No live RPC provider is used.

## Engines compared

| Name | What it is |
| --- | --- |
| `original-native`, `original-wasm` | `createZevmEngine({ fork })` as it is today |
| `access-list` | The best change without a new execution model: `eth_createAccessList`, then one batch |
| `speculative` | The scout alone, for upstreams without `eth_createAccessList` |
| `hybrid` | Both. This is the candidate |

## Limits

- `fork.blockNumber` must be pinned.
- `eth_sendRawTransaction`, JSON-RPC batches, and bundle simulation pass through unpredicted.
- The scout does not follow addresses from `CREATE`, EIP-7702 delegations, or precompile outputs. Those keys load
  one at a time, as they do today.
- A dependent chain (a linked list) on a fork-only contract has no parallelism to find, so it gains nothing.
- The access-list request sends the transaction being simulated to the upstream. Use `strategy: 'speculate'` when
  that must stay private; the upstream then sees only state reads, as it does today.
