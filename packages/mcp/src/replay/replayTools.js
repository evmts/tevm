import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { link, rename, rm, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { resolveFunction } from '../resolveFunction.js'
import { rpc } from '../rpc.js'
import { validateForkUrl } from '../validateForkUrl.js'
import { commonAbi } from './commonAbi.js'
import { createRpcRequester } from './createRpcRequester.js'
import { decodeCall, nameError } from './decodeCall.js'
import { classifyFailure } from './describeFailure.js'
import { explainRevert, TRACE_ADVICE } from './explainRevert.js'
import { fetchSignatures } from './fetchSignatures.js'
import { fetchVerifiedAbi } from './fetchVerifiedAbi.js'
import { findRootCause } from './findRootCause.js'
import { loadCallCase } from './loadCallCase.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { loadTransactionCase } from './loadTransactionCase.js'
import { parseReplay } from './parseReplay.js'
import { readTextFile } from './readTextFile.js'
import { renderReplayPage } from './renderReplayPage.js'
import { resolveReplayPath } from './resolveReplayPath.js'
import { runReplay } from './runReplay.js'
import { stopPendingRequests } from './stopPendingRequests.js'

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
/** MCP clients commonly stop waiting after 60 seconds. */
const TIME_BUDGET_MS = 50_000
/** Leaves time to capture state, run probes and verify the replay after earlier transactions. */
const RECONCILE_BUDGET_MS = 35_000

/** The caller gets an answer before it stops waiting, whatever the endpoint does. */
const HARD_LIMIT_MS = 57_000

/** @template T @param {Promise<T>} work @param {number} limitMs @returns {Promise<T>} */
const withDeadline = (work, limitMs) => {
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer
	/** @type {Promise<never>} */
	const late = new Promise((_resolve, reject) => {
		timer = setTimeout(() => {
			reject(new Error(`No answer within ${limitMs / 1000} seconds. ${TRACE_ADVICE}`))
		}, limitMs)
	})
	return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * @typedef {{
 *   allowedProjectRoots?: readonly string[],
 *   forkPolicy?: {allowPrivateForkUrls: boolean, allowedForkHosts?: ReadonlySet<string>},
 *   replays: ReturnType<typeof import('./createReplayStore.js').createReplayStore>
 * }} ReplayContext
 */

const NO_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'])

/**
 * Writes a file completely or not at all.
 * @param {string} path @param {string} contents @param {boolean} overwrite
 */
const writeReplay = async (path, contents, overwrite) => {
	// Both steps are atomic and never write through a symlink. A link fails when the path exists, and a rename replaces it.
	const draft = `${path}.${randomUUID()}.tmp`
	try {
		await writeFile(draft, contents, { flag: 'wx' })
		await (overwrite ? rename(draft, path) : link(draft, path))
	} catch (error) {
		// Some file systems have no links.
		if (overwrite || !NO_LINKS.has(/** @type {NodeJS.ErrnoException} */ (error).code ?? '')) throw error
		await writeFile(path, contents, { flag: 'wx' })
	} finally {
		await rm(draft, { force: true })
	}
}

/** Quotes a path for a shell. @param {string} path */
const quote = (path) => (/^[\w@%+=:,./\\ -]+$/.test(path) ? `"${path}"` : `'${path.replaceAll("'", `'\\''`)}'`)

/**
 * Runs one replay file and summarizes the result.
 * @param {string} text - Contents of a JSON replay.
 * @returns {Promise<Record<string, unknown>>} Verdict and decoded failure.
 * @example
 * ```js
 * import { readFile } from 'node:fs/promises'
 * import { replayText } from './replayTools.js'
 *
 * await replayText(await readFile('revert.tevm.json', 'utf8'))
 * ```
 */
export const replayText = async (text) => {
	const bundle = await parseReplay(text)
	const run = await runReplay(bundle, await loadEngineWasm())
	const failing = findRootCause(run.frame)?.path.at(-1)
	const abi = /** @type {import('viem').Abi} */ ([...Object.values(bundle.abis).flat(), ...commonAbi])
	const call = failing && (decodeCall(failing.input, abi) ?? decodeCall(failing.input, bundle.guesses ?? []))
	return {
		reproduced: run.reproduced,
		summary: failing
			? `${failing.to ?? 'contract creation'}${call ? `.${call.name}` : ''}: ${classifyFailure(failing, nameError(failing.output ?? '0x', abi, bundle.guesses)).text}`
			: 'The transaction did not revert.',
		status: run.outcome.status,
		gasUsed: BigInt(run.outcome.gasUsed).toString(),
		...(run.differences.length > 0 ? { differences: run.differences } : {}),
		...(bundle.transactionHash ? { transactionHash: bundle.transactionHash } : {}),
		chainId: bundle.chainId,
		blockNumber: BigInt(bundle.block.height ?? bundle.block.number).toString(),
		...(bundle.receiptMatch ? { receiptMatch: bundle.receiptMatch } : {}),
		digest: bundle.digest,
		networkRequests: 0,
	}
}

/**
 * MCP handlers that explain a revert, export it as an offline replay, and run an exported replay.
 *
 * @example
 * ```js
 * import { createReplayStore } from './createReplayStore.js'
 * import { replayTools } from './replayTools.js'
 *
 * await replayTools.evm_run_replay({ path: 'revert.tevm.json' }, sessions, { replays: createReplayStore() })
 * ```
 */
export const replayTools = {
	evm_explain_revert: async (
		/** @type {any} */ args,
		/** @type {any} */ sessions,
		/** @type {ReplayContext} */ context,
	) => {
		const finished = new AbortController()
		const signal = AbortSignal.any([AbortSignal.timeout(TIME_BUDGET_MS), finished.signal])
		const reconcile = AbortSignal.timeout(RECONCILE_BUDGET_MS)
		/** @param {(method: string, params: unknown[]) => Promise<any>} request @param {boolean} publicChain */
		const explain = async (request, publicChain) => {
			const data =
				args.data ?? (args.signature ? resolveFunction(undefined, args.signature, undefined, args.args).data : '0x')
			const replayCase = args.transactionHash
				? await loadTransactionCase(request, args.transactionHash, args.hardfork)
				: await loadCallCase(
						request,
						{
							from: args.from ?? ZERO_ADDRESS,
							...(args.to ? { to: args.to } : {}),
							data,
							...(args.value ? { value: BigInt(args.value) } : {}),
							...(args.gasLimit ? { gas: BigInt(args.gasLimit) } : {}),
						},
						{
							...(args.blockNumber ? { blockNumber: BigInt(args.blockNumber) } : {}),
							...(args.hardfork ? { hardfork: args.hardfork } : {}),
						},
					)
			const { explanation, bundle } = await explainRevert(replayCase, {
				signal: reconcile,
				...(args.abi ? { abi: args.abi } : {}),
				...(publicChain && args.abiLookup === 'sourcify'
					? {
							lookupAbi: (chainId, address) => fetchVerifiedAbi(chainId, address, { signal }),
							lookupSignatures: (unknown) => fetchSignatures(unknown, { signal }),
						}
					: {}),
			})
			return { ...explanation, replayId: context.replays.add(bundle) }
		}
		if (args.session)
			return sessions.withSession(args.session, (/** @type {any} */ client) =>
				explain((method, params) => rpc(client, method, /** @type {import('../rpc.js').RpcParams} */ (params)), false),
			)
		validateForkUrl(args.url, context.forkPolicy ?? { allowPrivateForkUrls: true })
		const request = stopPendingRequests(createRpcRequester(args.url, { signal }), reconcile)
		// Reads that nobody waits for anymore must not keep a command running.
		return withDeadline(explain(request, true), HARD_LIMIT_MS).finally(() => finished.abort())
	},
	evm_export_replay: async (
		/** @type {{replayId: string, path: string, format: 'json' | 'html', overwrite: boolean}} */ args,
		/** @type {unknown} */ _sessions,
		/** @type {ReplayContext} */ context,
	) => {
		const bundle = context.replays.get(args.replayId)
		const suffix = args.format === 'html' ? '.html' : '.json'
		if (!args.path.endsWith(suffix)) throw new Error(`A ${args.format} replay path must end in ${suffix}.`)
		const path = resolveReplayPath(args.path, context.allowedProjectRoots ?? [process.cwd()])
		if (existsSync(path) && (!args.overwrite || statSync(path).isDirectory()))
			throw new Error(
				statSync(path).isDirectory()
					? `${args.path} is a directory.`
					: `${args.path} already exists. Pass overwrite: true to replace it.`,
			)
		const contents = args.format === 'html' ? await renderReplayPage(bundle) : `${JSON.stringify(bundle, null, '\t')}\n`
		await writeReplay(path, contents, args.overwrite).catch((error) => {
			if (error.code === 'EEXIST') throw new Error(`${args.path} already exists. Pass overwrite: true to replace it.`)
			throw error
		})
		const shown = relative(process.cwd(), path) || path
		return {
			path,
			format: args.format,
			bytes: Buffer.byteLength(contents),
			digest: bundle.digest,
			run: args.format === 'html' ? `Open ${shown} in a browser.` : `npx -y @tevm/mcp replay ${quote(shown)}`,
			contains: 'Public chain state, calldata and ABIs. It does not contain the RPC URL.',
		}
	},
	evm_run_replay: async (
		/** @type {{path: string}} */ args,
		/** @type {unknown} */ _sessions,
		/** @type {ReplayContext} */ context,
	) => {
		const path = resolveReplayPath(args.path, context.allowedProjectRoots ?? [process.cwd()])
		return replayText(await readTextFile(path, args.path))
	},
}
