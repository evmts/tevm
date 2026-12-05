import solc from 'solc'
import { createImportResolver } from './createImportResolver.js'
import { loadProjectRemappings } from './loadProjectRemappings.js'
import { resolveProjectRoot } from './resolveProjectRoot.js'

/**
 * @typedef {{source?: string, sources?: Record<string, string>, contractName?: string, optimize?: boolean, remappings?: string[], projectRoot?: string}} CompileInput
 * @typedef {{abi: Array<Record<string, unknown>>, evm?: {bytecode?: {object?: string}, deployedBytecode?: {object?: string}}}} SolcContract
 * @typedef {{errors?: Array<{severity: string, formattedMessage: string}>, contracts?: Record<string, Record<string, SolcContract>>}} SolcOutput
 * @typedef {{allowedProjectRoots?: readonly string[]}} CompileOptions
 */

/** Source unit name used for the single-file `source` input. */
const singleFileName = 'Contract.sol'

/**
 * Picks the requested contract, accepting `Name` or `path/File.sol:Name`. Without a name it picks the
 * alphabetically first contract of the primary source file.
 *
 * @param {Record<string, Record<string, SolcContract>>} contracts - solc output contracts by source file.
 * @param {string} primary - Primary source unit name.
 * @param {string | undefined} requested - Requested contract name.
 * @returns {{sourceName: string, contractName: string, contract: SolcContract}} The selected contract.
 */
const selectContract = (contracts, primary, requested) => {
	const files = [primary, ...Object.keys(contracts).filter((file) => file !== primary)]
	const split = requested?.lastIndexOf(':') ?? -1
	const wantedFile = requested && split > 0 ? requested.slice(0, split) : undefined
	const wantedName = requested && split > 0 ? requested.slice(split + 1) : requested
	for (const sourceName of wantedFile ? [wantedFile] : files) {
		const names = Object.keys(contracts[sourceName] ?? {}).sort()
		const contractName = wantedName ?? names[0]
		const contract = contractName ? contracts[sourceName]?.[contractName] : undefined
		if (contractName && contract) return { sourceName, contractName, contract }
	}
	const available = Object.entries(contracts).flatMap(([file, byName]) =>
		Object.keys(byName).map((n) => `${file}:${n}`),
	)
	if (available.length === 0) throw new Error('Solidity compilation produced no contracts')
	throw new Error(`Contract "${requested}" was not found. Available contracts: ${available.join(', ')}`)
}

/**
 * Builds solc standard JSON input from single-file or multi-file sources.
 *
 * @param {CompileInput} input - Compile input.
 * @param {string | undefined} root - Validated real project directory.
 * @returns {{primary: string, json: string}} The primary source unit and serialized compiler input.
 */
const buildCompilerInput = (input, root) => {
	if (input.source !== undefined && Object.hasOwn(input.sources ?? {}, singleFileName))
		throw new Error(
			`sources must not contain "${singleFileName}" when source is set; source compiles as ${singleFileName}`,
		)
	/** @type {Record<string, {content: string}>} */
	const sources = {}
	if (input.source !== undefined) sources[singleFileName] = { content: input.source }
	for (const [name, content] of Object.entries(input.sources ?? {})) sources[name] = { content }
	const primary = input.source !== undefined ? singleFileName : Object.keys(sources)[0]
	if (!primary) throw new Error('Provide source or sources')
	const remappings = [...(root ? loadProjectRemappings(root) : []), ...(input.remappings ?? [])]
	const settings = {
		optimizer: { enabled: input.optimize ?? true, runs: 200 },
		...(remappings.length > 0 ? { remappings } : {}),
		outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
	}
	return { primary, json: JSON.stringify({ language: 'Solidity', sources, settings }) }
}

/**
 * Compiles Solidity with the bundled solc compiler. Accepts one `source` file, a `sources` map for
 * multi-file projects, and a `projectRoot` whose `.sol` files, `foundry.toml`, `remappings.txt`, and `lib/`
 * satisfy imports. `projectRoot` must lie inside one of `allowedProjectRoots` (default: `process.cwd()`),
 * and imports never resolve outside `projectRoot` or to non-`.sol` files.
 *
 * @param {CompileInput} input - Solidity sources and compiler options.
 * @param {CompileOptions} [options] - Directories a `projectRoot` may name. Defaults to `[process.cwd()]`.
 * @returns {{contractName: string, sourceName: string, abi: Array<Record<string, unknown>>, bytecode: `0x${string}`, deployedBytecode: `0x${string}`, compilerVersion: string, warnings: string[]}} The selected contract artifact.
 *
 * @example
 * ```js
 * import { compileSolidity } from '@tevm/mcp'
 *
 * const artifact = compileSolidity({
 *   source: 'contract Counter { uint public count; }',
 *   contractName: 'Counter',
 * })
 * console.log(artifact.bytecode)
 * ```
 */
export const compileSolidity = (input, options = {}) => {
	const root = input.projectRoot
		? resolveProjectRoot(input.projectRoot, options.allowedProjectRoots ?? [process.cwd()])
		: undefined
	const { primary, json } = buildCompilerInput(input, root)
	const findImports = root
		? createImportResolver(root)
		: (/** @type {string} */ path) => ({ error: `Import "${path}" is not in sources; pass it or set projectRoot` })
	const output = /** @type {SolcOutput} */ (JSON.parse(solc.compile(json, { import: findImports })))
	const diagnostics = Array.isArray(output.errors) ? output.errors : []
	const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
	if (errors.length > 0) {
		throw new Error(`Solidity compilation failed:\n${errors.map((error) => error.formattedMessage).join('\n')}`)
	}
	const { sourceName, contractName, contract } = selectContract(output.contracts ?? {}, primary, input.contractName)
	const bytecode = contract.evm?.bytecode?.object
	const deployedBytecode = contract.evm?.deployedBytecode?.object
	if (typeof bytecode !== 'string' || bytecode.length === 0) {
		throw new Error(`Contract "${contractName}" has no deployable bytecode`)
	}
	return {
		contractName,
		sourceName,
		abi: contract.abi,
		bytecode: `0x${bytecode}`,
		deployedBytecode: `0x${deployedBytecode ?? ''}`,
		compilerVersion: solc.version(),
		warnings: diagnostics
			.filter((diagnostic) => diagnostic.severity === 'warning')
			.map((diagnostic) => diagnostic.formattedMessage),
	}
}
