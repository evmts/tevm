# PORT-4167: revert errors that say what would make the call succeed

Decision: **EXPERIMENT**. Nothing in `packages/` changes. Base: `68ee33872455f1fb61d7f013cb193496a5808a7b`.

## The job

`@tevm/errors` is published by this repository and is the error surface of `tevm/errors`, `@tevm/node`, `@tevm/server`,
`@tevm/contract` and `@tevm/utils`. Its user is a developer whose call just reverted. They need to know which check
failed, with which values, and what to change. Today `client.tevmCall` rejects with `execution reverted`; the revert
data is on the error, but undecoded.

|     | Design                                                                                      | What the developer gets                              |
| --- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A   | Today: `NativeRpcError`                                                                     | The engine message and raw data                      |
| B   | Best report on the current stack: decode with known ABIs, follow failed `callTracer` frames | The reason, and usually the contract                 |
| C   | This experiment: follow the failing branch back to its inputs, then replay changed inputs   | The condition with its values, and tested boundaries |

```
Reverted: StepFailed()
  at Desk.pullHidden > Coin.transferFrom (0x5fbd…0aa3 pc 922)
  because amount (80) > Coin.balances[0x7099…79c8] (70)
  The call succeeds with any one of these (each replayed):
    - Coin.balances[0x7099…79c8] at least 80 (now 70; 79 still fails)
    - amount at most 70 (now 80; 71 still fails)
```

(Addresses shortened here.)

## How it works

1. `shadow.js` walks one `debug_traceCall` struct log and records where every word came from, across memory, storage,
   calldata, return data and call frames. Concrete values come from the engine.
2. `solve.js` takes branches from the failure backwards and proposes one-input changes that would flip each.
   `evaluate.js` drops proposals that would not.
3. `explainRevert.js` replays each proposal on the engine, and keeps it only if the whole call then succeeds. It then
   narrows the value until the passing and failing values are adjacent. If a change only exposes the next failure, it
   continues from there and reports the changes needed together.

The solver can be wrong or incomplete. The replay decides what is reported, so a gap costs an answer, not a false one.
`withExplanations(client)` rejects with the original error object plus an `explanation` property, or `explanationError`
if explaining itself failed.

## Run it

Needs Node 22, bun and npm registry access. No RPC endpoint is used.

```bash
cd experiments/PORT-4167
npm run setup                 # npm packages, plus a local bundle of this checkout's TEVM packages
npm run demo                  # A, B and C on one failing call; `npm run demo -- decoy` for another
npm test
npm run evaluate -- --suite=scenarios,realworld,heldout
npm run evaluate -- --suite=random --seed=5 --count=100 --shapes=third
npm run scale
```

## Results

Linux x64, Node 22.24, `@evmts/zevm` 0.2.0, shared 4-core machine. All three reports get the same calls and the same text
scorer (`test/score.js`): _located_ means the innermost frame named holds the failing check; _values_ means the text
contains both the current value and the boundary.

| Suite                              | Calls | Located A / B / C | Values A / B / C | C p50 / max   |
| ---------------------------------- | ----- | ----------------- | ---------------- | ------------- |
| Scenarios                          | 19    | 0 / 16 / 19       | 0 / 1 / 19       | 4.2 / 11.5 ms |
| OpenZeppelin, Uniswap V2, WETH9    | 17    | 0 / 16 / 16       | 0 / 6 / 17       | 13.4 / 272 ms |
| Solady, Solmate, others (held out) | 11    | 0 / 11 / 11       | 0 / 1 / 11       | 4.3 / 11.6 ms |
| Generated, family 1                | 200   | 0 / 107 / 200     | 0 / 0 / 200      | 9.0 / 19.8 ms |
| Generated, family 2                | 100   | 0 / 65 / 100      | 0 / 1 / 100      | 8.0 / 20.3 ms |
| Generated, family 3                | 100   | 0 / 56 / 100      | 0 / 0 / 87       | 9.0 / 19.3 ms |

A takes about 0.2 to 0.3 ms and B about 0.4 to 1.3 ms at p50.

**The first two suites and generated families 1 and 2 are tuned.** Scores from the single run after each source freeze,
before any fix prompted by it: held-out packages 11/11, family 1 170/200, family 2 76/100, family 3 87/100. Family 3 has
had no fix. The ground truth of two OpenZeppelin cases was corrected after the first run, which showed that a second
condition also failed in each.

After the table was measured, the source was formatted and a failed snapshot restore was made visible. The first three
suites and family 3 were rerun and gave the same scores.

**Independent check.** Each reported alternative is written into real state and sent as a mined transaction, with no
override. In the table's runs all 1,208 succeeded, and each failed one step past its boundary. Bounds compared with
the block clock get an hour of slack, because the clock moves before mining. Chain state was unchanged after every call.

**Family 2 also exposed a defect this check missed:** for `a >> 1` the tested value was right but the text gave it
in shifted units. That is fixed, and the scorer now compares the text with the tested value.

**Negative controls.** A successful call gives no explanation. An unconditional revert gives no remedy. A target without
code is named as such. A handled inner failure is not blamed, where B blames it. A node without tracing gives the reason only.

**Other conditions.** Unoptimized and `viaIR` builds gave the same scores on the suites run. Without ABIs, C reports
slots and byte offsets; values stayed at 19/19 and 11/11 but fell to 16/17 on the second suite. Without snapshots,
two real-world calls lost their joint answer.

**Length.** Cost follows trace length: 4 ms at 194 steps, 63 ms at 6,926, 226 ms at 27,326, 463 ms at 54,526. Past the
engine's 32 MiB trace budget there is no explanation, and the report says so.

## Limits

- "Succeeds" means the call no longer reverts. It does not mean the change is a good idea: raising a balance is a
  diagnosis, not advice.
- 13 of 100 family 3 calls got correct storage remedies but not the argument that was planted.
- Joint causes that involve state need `allowSnapshot`, which writes and then restores the node. It is off by default
  because a concurrent writer could lose a transaction.
- B is one reasonable design. It follows the deepest failed frame, which finds swallowed errors but blames handled ones.
  A version with source maps would show the failing line; that was not built or compared.
- Not covered: contract creation, precompile internals, `tevmContract`, mined transactions, forks and remote nodes.
- No developer was timed. That C saves debugging time is an inference from the report's content.

## Decision and threshold

EXPERIMENT, not SWITCH: the output is something neither A nor B can give, but every contract call here was chosen or
generated by the author of the code.

Collect at least 200 reverting calls from the existing test suites of at least 20 projects not used here.

- **SWITCH** (offer it as an opt-in on `tevmCall`) if at least 80% get a remedy, every remedy not tied to the clock is
  confirmed by a mined transaction, p95 is under 250 ms, and fewer than 10% exceed the trace budget.
- **STAY** (ship B alone) if fewer than 60% get a remedy, or any such remedy fails when mined.
- Otherwise keep experimenting.
