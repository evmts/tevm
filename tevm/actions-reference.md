This reference lists the exports of `tevm/actions` in the Tevm 2.x workspace. Older links to handler and JSON-RPC procedure pages may still resolve. If you followed one of those links, check the version of Tevm installed in your project before migrating to the helpers below.

In `MineParams`, `blocks` sets the number of blocks to mine and `interval` requests the spacing between block timestamps in seconds. Use `blocks` in place of the former `blockCount` field. `DeployParams` requires creation bytecode in `bytecode` and has no `salt` field. Neither type takes type arguments.
