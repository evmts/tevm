import { createRequire } from 'node:module'
import { createImportResolver } from './createImportResolver.js'
import { loadProjectRemappings } from './loadProjectRemappings.js'
import { resolveProjectRoot } from './resolveProjectRoot.js'

/**
 * @typedef {{source?: string, sources?: Record<string, string>, contractName?: string, optimize?: boolean, remappings?: string[], projectRoot?: string}} CompileInput
 * @typedef {{abi: Array<Record<string, unknown>>, evm?: {bytecode?: {object?: string, linkReferences?: Record<string, Record<string, unknown[]>>}, deployedBytecode?: {object?: string}}}} SolcContract
 * @typedef {{errors?: Array<{severity: string, formattedMessage: string}>, contracts?: Record<string, Record<string, SolcContract>>}} SolcOutput
 * @typedef {{allowedProjectRoots?: readonly string[]}} CompileOptions
 * @typedef {{compile: (input: string, callbacks?: {import?: (path: string) => {contents: string} | {error: string}}) => string, version: () => string}} SolcModule
 */

/** Source unit name used for the single-file `source` input. */
const singleFileName = 'Contract.sol'
const MAX_SOURCE_FILES = 256
const MAX_SOURCE_BYTES = 2 * 1024 * 1024
const HEX_BYTECODE_RE = /^[0-9a-fA-F]+$/

/** @type {SolcModule | undefined} */
let cachedSolc

/**
 * Lazily loads `solc` on first compile so server startup pays zero WASM initialization cost.
 *
 * @returns {SolcModule}
 */
const loadSolc = () => {
	if (!cachedSolc) {
		const require = createRequire(import.meta.url)
		cachedSolc = /** @type {SolcModule} */ (require('solc'))
	}
	return cachedSolc
}

/**
 * Picks the requested contract, accepting `Name` or `path/File.sol:Name`. Without a name it picks the
 * alphabetically first deployable contract of the primary source file. If none can deploy, keep
 * the original diagnostic for the first name.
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
		const byName = Object.hasOwn(contracts, sourceName) ? contracts[sourceName] : undefined
		if (!byName) continue
		const names = Object.keys(byName).sort()
		// solc emits an empty object for interfaces and abstract contracts, and non-hex
		// placeholders for external libraries that still need addresses.
		const contractName =
			wantedName ?? names.find((name) => HEX_BYTECODE_RE.test(byName[name]?.evm?.bytecode?.object ?? '')) ?? names[0]
		const contract = contractName && Object.hasOwn(byName, contractName) ? byName[contractName] : undefined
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
	if (input.source !== undefined && Object.hasOwn(input.sources ?? {}, singleFileName)) {
		throw new Error(
			`sources must not contain "${singleFileName}" when source is set; source compiles as ${singleFileName}`,
		)
	}
	/** @type {Record<string, {content: string}>} */
	const sources = {}
	let totalBytes = 0
	let fileCount = 0
	/** @param {string} name @param {string} content */
	const addSource = (name, content) => {
		if (++fileCount > MAX_SOURCE_FILES) throw new Error(`Too many Solidity source files (max ${MAX_SOURCE_FILES})`)
		totalBytes += Buffer.byteLength(content, 'utf8')
		if (totalBytes > MAX_SOURCE_BYTES) throw new Error(`Total Solidity source exceeds ${MAX_SOURCE_BYTES} bytes`)
		sources[name] = { content }
	}
	if (input.source !== undefined) addSource(singleFileName, input.source)
	for (const [name, content] of Object.entries(input.sources ?? {})) addSource(name, content)
	const primary = input.source !== undefined ? singleFileName : Object.keys(sources)[0]
	if (!primary) throw new Error('Provide source or sources')
	const remappings = [...(root ? loadProjectRemappings(root) : []), ...(input.remappings ?? [])]
	const settings = {
		optimizer: { enabled: input.optimize ?? true, runs: 200 },
		...(remappings.length > 0 ? { remappings } : {}),
		outputSelection: {
			'*': { '*': ['abi', 'evm.bytecode.object', 'evm.bytecode.linkReferences', 'evm.deployedBytecode.object'] },
		},
	}
	return { primary, json: JSON.stringify({ language: 'Solidity', sources, settings }) }
}

/**
 * Compiles a single `source` or a `sources` map with the bundled solc compiler on first use.
 * Set `projectRoot` to resolve local Solidity imports with Foundry remappings. It must be inside
 * one of `allowedProjectRoots`. The default allowed root is the current working directory.
 *
 * Omitting `contractName` selects the first contract in alphabetical order with usable bytecode
 * in the primary source. Name an interface or an unlinked contract explicitly to get its diagnostic.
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
	const solc = loadSolc()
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
	const linkRefs = Object.entries(contract.evm?.bytecode?.linkReferences ?? {}).flatMap(([file, libs]) =>
		Object.keys(libs).map((lib) => `${file}:${lib}`),
	)
	if (linkRefs.length > 0 || !HEX_BYTECODE_RE.test(bytecode)) {
		const suffix = linkRefs.length > 0 ? `: ${linkRefs.join(', ')}` : ''
		throw new Error(`Contract "${contractName}" requires external library linking${suffix}`)
	}
	return {
		contractName,
		sourceName,
		abi: contract.abi,
		bytecode: `0x${bytecode}`,
		deployedBytecode: `0x${deployedBytecode && HEX_BYTECODE_RE.test(deployedBytecode) ? deployedBytecode : ''}`,
		compilerVersion: solc.version(),
		warnings: diagnostics
			.filter((diagnostic) => diagnostic.severity === 'warning')
			.map((diagnostic) => diagnostic.formattedMessage),
	}
}
