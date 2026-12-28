# Hive Test Harness

This harness lets Tevm run in a Hive-style execution client flow and saves artifacts for debugging.

## Dependencies

- Node.js 24 is required by CI, Hive container tests, and local harness runs.
- Optional: `hive` binary in PATH for simulator-backed runs.

## Commands

- Local smoke suite (no Hive binary required):
  - `pnpm test:hive:smoke`
- Hive rpc-compat suite (requires Hive):
  - `pnpm test:hive`

The local smoke suite runs an isolated memory client with `allowEngineMethods: true` on
`127.0.0.1`. It checks the three public RPC methods and requires a string array from
`engine_exchangeCapabilities`. The ordinary CLI and container retain their public RPC
defaults. To use another port, set both `TEVM_HIVE_PORT` and `TEVM_RPC_URL`.

## Environment

- `HIVE_SUITE=smoke|rpc-compat` (default `smoke`)
- `TEVM_RPC_URL=http://127.0.0.1:8545`
- `START_LOCAL_TEVM=true|false` (default `true`)
- `TEVM_HIVE_PREFLIGHT=true|false` (default `true`, builds the smoke packages or CLI before local start)
- `HIVE_SIM=ethereum/rpc-compat`
- `HIVE_BIN=hive`
- `HIVE_ARTIFACT_DIR=test/hive/artifacts`
- `TEVM_CLIENT_CMD` overrides the local launcher with a shell script. The rpc-compat suite defaults to `test/hive/scripts/tevm-hive-node.sh`.

## Artifacts

The harness writes fresh reports in the ignored `test/hive/artifacts` directory. Retained examples live in `test/hive/examples` and survive cleanup.

Readiness requires a working `web3_clientVersion` within one second per probe. Each smoke call has five seconds to receive a complete, successful HTTP response and a valid method result.

Each run writes the following files.

- `tevm-hive-<suite>.log`
- `tevm-hive-<suite>.json`
- Hive simulator outputs when `HIVE_SUITE` is not `smoke`

When a run fails, the harness still writes `tevm-hive-<suite>.json` with `ok=false` and exit metadata.

## Adapter Options

- Process wrapper: `test/hive/scripts/tevm-hive-node.sh`
- Container adapter: `test/hive/client/Dockerfile` + `test/hive/client/entrypoint.sh`

From a checkout with `vendor/flows` initialized, build the client image with
`docker build -f test/hive/client/Dockerfile -t tevm-hive .`. The image builds the
CLI and the platform addon from the pinned native sources. Run it with
`docker run --rm -p 8545:8545 tevm-hive`.

To target an already-running local Tevm node with Engine methods enabled:

- `START_LOCAL_TEVM=false TEVM_RPC_URL=http://127.0.0.1:8545 pnpm test:hive:smoke`

Smithers/manual artifact-oriented commands:

- `pnpm test:hive:smithers:smoke`
- `pnpm test:hive:smithers:rpc-compat`

## Current Placeholders

- devp2p: placeholder only in this harness.
- sync peer orchestration: placeholder only in this harness.
