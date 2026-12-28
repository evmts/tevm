import { z } from 'zod'
import { toolSchemas } from './toolSchemas.js'

/** @type {Record<string, string>} */
const descriptions = {
	evm_explain_revert:
		'Explain why a mined transaction or an unsent call reverted. Start here when a user gives a failed transaction hash. Runs the transaction locally, compares status, gas and logs with the receipt, then returns the first contract that failed, the decoded error, the call path, the storage it read, and which single change makes it succeed. Sends nothing to the chain and needs no API key. Returns a replayId for evm_export_replay.',
	evm_export_replay:
		'Save an explained revert as one file that runs offline: json for tests and bug reports, or html that re-runs the transaction in a browser. Takes the replayId from evm_explain_revert. Writes only inside the server working directory and never replaces a file unless overwrite is true.',
	evm_run_replay:
		'Run an exported json replay with no network access and check that it still gives the recorded status, gas, return data and logs. Use it to confirm a bug report or to verify a replay from someone else.',
	evm_create_session:
		'Create a fresh local in-process EVM. Use this before compiling, deploying, or testing contracts without a fork. Returns an isolated session handle.',
	evm_fork_chain:
		'Fork an EVM chain from a public HTTP RPC URL, optionally at an exact block. Use this to inspect or modify real mainnet, Optimism, or Base state locally. Returns an isolated session handle.',
	evm_close_session:
		'Close an EVM session when its state is no longer needed. Use this to release memory before creating more sessions.',
	evm_call_contract:
		'Read a contract without changing state. Use an ABI or one human-readable function signature. Returns decoded and raw output.',
	evm_send_transaction:
		'Execute a state-changing contract function and add it to the session txpool. Use evm_mine afterward to commit it. Returns a gas estimate and transaction hash. Read the mined receipt for actual gas use and logs.',
	evm_deploy_contract:
		'Deploy EVM bytecode or compile and deploy Solidity source into a session. The deployment enters the txpool, so use evm_mine to commit it. Returns the predicted address, gas limit, and transaction hash. Confirm creation in the mined receipt.',
	evm_get_account:
		'Inspect account balance, nonce, code, and an optional exact storage slot. Use this for debugging local overrides or reading forked contract storage.',
	evm_set_account:
		'Directly overwrite balance, nonce, code, or storage without a transaction. Use this cheatcode surface to construct otherwise difficult debugging states.',
	evm_mine:
		'Mine pending transactions and advance time in an EVM session. Use after writes or deployments, or to test block-dependent behavior.',
	evm_get_block:
		'Query the latest block or a block by number or hash from an EVM session. Optionally include full transactions.',
	evm_get_transaction_receipt:
		'Fetch a mined transaction receipt by hash. Use after evm_mine to verify status, gas, logs, and contract creation.',
	evm_get_txpool:
		'Inspect pending and queued transactions plus txpool counts. Use before mining to reason about writes waiting for inclusion.',
	evm_trace_call:
		"Trace a contract call. tracer 'structLogger' (default) returns opcode steps as a bounded head and tail; 'callTracer' returns the call tree with logs; 'prestateTracer' returns touched accounts, or pre and post state with diffMode. A failing call still returns its trace plus the decoded Error, Panic, or ABI custom error instead of throwing. When the engine lacks a tracer for debug_traceCall, the call is replayed as a mined transaction inside a reverted snapshot and the result says so in source and diagnostic.",
	evm_compile_solidity:
		"Compile Solidity to ABI, creation bytecode, and runtime bytecode. Pass one file as source, several files as sources keyed by path, and projectRoot to resolve imports and foundry.toml, remappings.txt, or lib/ remappings from a local Foundry project. projectRoot must be inside the server's working directory (or its allowedProjectRoots), and only .sol files inside projectRoot can be imported.",
	evm_impersonate:
		'Start or stop impersonating any address so eth_sendTransaction accepts it as sender without its key. Use on forks to act as whales, DAOs, multisigs, or protocol owners.',
	evm_snapshot:
		'Capture the session state, blocks, and txpool and return a snapshot id. Use before trying a hypothesis, exploit, or fix so evm_revert can restore it without re-forking. The engine keeps at most 64 snapshots and drops the oldest when full; evm_deal_erc20, evm_simulate_bundle, and replayed traces each take internal snapshots, so revert or re-take old snapshots before they age out.',
	evm_revert:
		'Restore a snapshot taken by evm_snapshot. Reverting consumes that snapshot and drops every snapshot taken after it; take a new one to branch again. Returns reverted: false for unknown, consumed, or evicted ids (the engine keeps at most 64 snapshots).',
	evm_deal_erc20:
		"Set an account's ERC-20 balance by finding the storage slot behind balanceOf(holder) and overwriting it. Discovery uses eth_createAccessList and probes Solidity and Vyper mapping slots, verifying each in a reverted snapshot. Pass slot to skip discovery. totalSupply is unchanged.",
	evm_simulate_bundle:
		'Simulate an ordered list of calls or deployments as mined transactions, then restore the session exactly. Returns each receipt status, gas used, logs, decoded output or revert reason, ERC-20 Transfer logs and top-level ETH value transfers, and their net per token and holder (gas fees, internal ETH transfers, and ERC-721/1155 transfers are not counted). Senders are impersonated and replays are fee-free, so unfunded senders work.',
}

/** Tools that only return data. Session state, files and chains stay as they were. */
const READ_ONLY = new Set([
	'evm_explain_revert',
	'evm_run_replay',
	'evm_compile_solidity',
	'evm_call_contract',
	'evm_get_account',
	'evm_get_block',
	'evm_get_transaction_receipt',
	'evm_get_txpool',
	'evm_trace_call',
	'evm_simulate_bundle',
])
/** Tools that discard session state or can replace a file. Other writes only change an isolated session. */
const DESTRUCTIVE = new Set(['evm_close_session', 'evm_revert', 'evm_set_account', 'evm_export_replay'])
/** Tools that contact a server the caller names. */
const OPEN_WORLD = new Set(['evm_explain_revert', 'evm_fork_chain'])

/**
 * MCP tool metadata with agent-oriented names, descriptions, and JSON Schemas.
 *
 * @type {Array<{name: string, description: string, inputSchema: Record<string, unknown>}>}
 *
 * @example
 * ```js
 * import { toolDefinitions } from '@tevm/mcp'
 *
 * console.log(toolDefinitions.map((tool) => tool.name))
 * ```
 */
export const toolDefinitions = Object.entries(toolSchemas).map(([name, schema]) => ({
	name,
	description: descriptions[name] ?? `Execute the ${name} Tevm EVM operation.`,
	inputSchema: z.toJSONSchema(schema),
	annotations: {
		readOnlyHint: READ_ONLY.has(name),
		destructiveHint: DESTRUCTIVE.has(name),
		openWorldHint: OPEN_WORLD.has(name),
	},
}))
