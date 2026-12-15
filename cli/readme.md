# TEVM CLI

Native ZEVM commands, persistent local sessions, and a JSON-RPC server. Build the native addon with the [repository setup](../README.md), then build the CLI with `pnpm --dir cli run build:app`.

```sh
node cli/dist/cli.js session demo --local --json
node cli/dist/cli.js set-code --address 0x0000000000000000000000000000000000000123 --code 0x602a60005260206000f3 --session demo --json
node cli/dist/cli.js call --to 0x0000000000000000000000000000000000000123 --session demo --json
node cli/dist/cli.js call --to 0x0000000000000000000000000000000000000123 --trace --session demo --json
node cli/dist/cli.js serve --host 127.0.0.1 --port 8545 --json
```

`--json` runs commands directly and prints a stable result envelope. Interactive commands open an editable script linked to the current CLI installation; they do not install another execution engine.

`contract` accepts `--abi`, `--function-name`, and JSON `--args`. `call` and `contract` simulate by default; `--submit` mines a transaction and `--queue` defers mining. `deploy` accepts creation bytecode and mines unless queued. It rejects `--to` and `--data`. Use `call` to target an existing address. `mine --block-count 2` advances a session. Signed raw transactions use `send-raw-transaction`.

Use `--queue` with a named `--session`. These commands run directly and persist pending transactions as signed bytes in the session file. Mining restores the same transaction hashes. A later `--submit` also mines eligible transactions. The CLI rejects `--queue` together with `--submit`.

```sh
node cli/dist/cli.js session demo --local --json
node cli/dist/cli.js call --session demo --queue --to 0x00000000000000000000000000000000000000aa --value 7 --json
node cli/dist/cli.js mine --session demo --json
```

`dump-state` writes a JSON-encoded native hex blob, which `load-state` restores. Sessions retain that blob and local height. Commands sharing a session wait up to ten seconds for its lock before reading. After a crash, confirm that no command is using the session before removing the empty lock directory shown in the error. Fork sessions retain their upstream URL and pinned block. ZEVM 0.2 starts at the upstream block number. A session pinned at 123 and mined twice reopens at 125.

Tracing returns native opcode steps, gas, output and failure status. JavaScript step callbacks, custom JavaScript precompiles, and direct state-manager mutation are retired. Unlocked native transaction submission currently uses legacy fees; typed transactions can be signed externally and submitted raw.

Project creation, Solidity compilation, ABI generation, viem read commands, and the interactive server remain available. See the [migration guide](../docs/native-engine-migration.md) for the new public API.
