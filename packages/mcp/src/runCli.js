import { existsSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import manifest from '../package.json' with { type: 'json' }
import { createSessionManager } from './createSessionManager.js'
import { executeTool } from './executeTool.js'
import { formatExplanation } from './replay/formatExplanation.js'
import { readTextFile } from './replay/readTextFile.js'
import { replayText } from './replay/replayTools.js'
import { startMcpServer } from './startMcpServer.js'

const HELP = `tevm-mcp ${manifest.version}

Usage
  tevm-mcp [--tools all|replay]              Start the MCP server on standard input and output
  tevm-mcp explain <hash> --rpc <url>        Explain a reverted transaction
  tevm-mcp replay <file.json>                Run an exported replay without a network

Options for explain
  --rpc <url>      RPC endpoint. Default: the ETH_RPC_URL environment variable.
  --out <file>     Save the replay. Use .json, or .html to open it in a browser. Repeat to save both.
  --abi <file>     Contract ABI, or a Foundry or Hardhat artifact, to name custom errors.
  --no-lookup      Do not send contract addresses and selectors to sourcify.dev for names.
  --force          Replace an existing --out file.

Options for explain and replay
  --json           Print JSON.

Exit codes
  0  explain: a cause was found, or the transaction succeeded. replay: the result was reproduced.
  1  explain: inconclusive. replay: the result differs.
  2  The command could not run.`

/** @param {string} path */
const readAbi = async (path) => {
	const parsed = JSON.parse(await readTextFile(path))
	const abi = Array.isArray(parsed) ? parsed : parsed?.abi
	if (!Array.isArray(abi)) throw new Error(`${path} does not contain an ABI.`)
	return abi
}

/**
 * Rejects an output path before the slow part of the command runs.
 * @param {string} path @param {boolean} force
 */
const checkOutput = (path, force) => {
	if (!/\.(json|html)$/.test(path)) throw new Error(`--out ${path} must end in .json or .html.`)
	if (!existsSync(dirname(resolve(path)))) throw new Error(`The directory of ${path} does not exist.`)
	if (!existsSync(path)) return
	if (statSync(path).isDirectory()) throw new Error(`${path} is a directory.`)
	if (!force) throw new Error(`${path} already exists. Pass --force to replace it.`)
}

/** @typedef {{out: (text: string) => void, env: Record<string, string | undefined>}} CliHost */

/** @param {string[]} args @param {CliHost} host */
const explain = async (args, host) => {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			rpc: { type: 'string' },
			out: { type: 'string', multiple: true, default: [] },
			abi: { type: 'string' },
			'no-lookup': { type: 'boolean', default: false },
			force: { type: 'boolean', default: false },
			json: { type: 'boolean', default: false },
		},
	})
	const [transactionHash, ...extra] = positionals
	const url = values.rpc ?? host.env['ETH_RPC_URL']
	if (!transactionHash || extra.length > 0)
		throw new Error('Pass one transaction hash: tevm-mcp explain <hash> --rpc <url>')
	if (!url) throw new Error('Pass --rpc <url> or set ETH_RPC_URL.')
	const outputs = [...new Map(values.out.map((path) => [resolve(path), path])).values()]
	for (const path of outputs) checkOutput(path, values.force)
	const sessions = createSessionManager({ maximumSessions: 1 })
	const explanation = /** @type {Record<string, any>} */ (
		await executeTool(
			'evm_explain_revert',
			{
				url,
				transactionHash,
				abiLookup: values['no-lookup'] ? 'none' : 'sourcify',
				...(values.abi ? { abi: await readAbi(values.abi) } : {}),
			},
			sessions,
		)
	)
	/** @type {Array<Record<string, any>>} */
	const files = []
	/** @type {unknown} */
	let failure
	for (const path of outputs) {
		const format = path.endsWith('.html') ? 'html' : 'json'
		const target = { replayId: explanation['replayId'], path, format, overwrite: values.force }
		try {
			// The user typed this path, so any directory is allowed.
			const roots = { allowedProjectRoots: [process.cwd(), '/'] }
			files.push(/** @type {Record<string, any>} */ (await executeTool('evm_export_replay', target, sessions, roots)))
		} catch (error) {
			failure ??= error
		}
	}
	host.out(values.json ? JSON.stringify({ ...explanation, files }, null, 2) : formatExplanation(explanation, files))
	// The explanation is already printed, so a full disk does not lose it.
	if (failure) throw failure
	return explanation['status'] === 'inconclusive' ? 1 : 0
}

/** @param {string[]} args @param {CliHost} host */
const replay = async (args, host) => {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: { json: { type: 'boolean', default: false } },
	})
	const [path, ...extra] = positionals
	if (!path || extra.length > 0) throw new Error('Pass one file: tevm-mcp replay <file.json>')
	const result = /** @type {Record<string, any>} */ (await replayText(await readTextFile(path)))
	host.out(
		values.json
			? JSON.stringify(result, null, 2)
			: [
					result['reproduced'] ? 'Reproduced offline' : 'Not reproduced',
					`  ${result['summary']}`,
					`  ${result['status']}, ${result['gasUsed']} gas, chain ${result['chainId']}, block ${result['blockNumber']}`,
					...(result['receiptMatch'] ? [`  When exported: ${result['receiptMatch'].detail}`] : []),
					.../** @type {string[]} */ (result['differences'] ?? []).map((line) => `  ${line}`),
				].join('\n'),
	)
	return result['reproduced'] ? 0 : 1
}

/** @param {string[]} args */
const serve = async (args) => {
	const { values } = parseArgs({ args, options: { tools: { type: 'string', default: 'all' } } })
	if (values.tools !== 'all' && values.tools !== 'replay') throw new Error('--tools must be all or replay.')
	const server = await startMcpServer({ tools: values.tools })
	let shuttingDown = false
	const shutdown = () => {
		if (shuttingDown) return
		shuttingDown = true
		void server.close().finally(() => process.exit(0))
	}
	process.once('SIGINT', shutdown)
	process.once('SIGTERM', shutdown)
	return undefined
}

/**
 * Runs the `tevm-mcp` command. Without a subcommand it starts the MCP server.
 *
 * @param {string[]} args - Arguments after the program name.
 * @param {CliHost} [host] - Output and environment.
 * @returns {Promise<number | undefined>} Exit code, or `undefined` while the server runs.
 *
 * @example
 * ```js
 * import { runCli } from './runCli.js'
 *
 * await runCli(['--version'])
 * ```
 */
export const runCli = async (args, host = { out: (text) => console.log(text), env: process.env }) => {
	const [command] = args
	if (command === '--help' || command === '-h' || command === 'help') {
		host.out(HELP)
		return 0
	}
	if (command === '--version' || command === '-v') {
		host.out(manifest.version)
		return 0
	}
	if (args.includes('--help') || args.includes('-h')) {
		host.out(HELP)
		return 0
	}
	if (command === 'explain') return explain(args.slice(1), host)
	if (command === 'replay') return replay(args.slice(1), host)
	if (command === undefined || command.startsWith('--')) return serve(args)
	throw new Error(`Unknown command: ${command}. Run tevm-mcp --help.`)
}
