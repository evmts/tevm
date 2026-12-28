import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { readEngineWasm } from './loadEngineWasm.js'
import { pageTemplate } from './pageTemplate.js'

/** The build puts the page script next to the server. Source runs use the build output. */
const defaultDirectories = () => {
	const here = dirname(typeof __filename === 'string' ? __filename : fileURLToPath(import.meta.url))
	return [here, join(here, '../../dist')]
}

/** @param {readonly string[]} directories */
const readRuntime = async (directories) => {
	for (const directory of directories) {
		const text = await readFile(join(directory, 'replay-page.global.js'), 'utf8').catch(() => undefined)
		if (text) return text.replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n')
	}
	throw new Error('The replay page script is missing. Build @tevm/mcp first.')
}

/**
 * Renders a replay as one HTML file. The page contains the engine, the chain state and the transaction, runs them
 * when it opens, and has a content security policy that blocks all requests.
 *
 * @param {import('./types.js').ReplayBundle} bundle - Bundle to embed.
 * @param {readonly string[]} [directories] - Where to look for the built page script.
 * @returns {Promise<string>} HTML document of about 1.2 MB.
 *
 * @example
 * ```js
 * import { writeFile } from 'node:fs/promises'
 * import { renderReplayPage } from './renderReplayPage.js'
 *
 * await writeFile('revert.html', await renderReplayPage(bundle))
 * ```
 */
export const renderReplayPage = async (bundle, directories = defaultDirectories()) => {
	const [runtime, engine] = await Promise.all([
		readRuntime(directories),
		readEngineWasm().then((wasm) => promisify(gzip)(wasm)),
	])
	/** @type {Array<readonly [string, string]>} */
	const facts = [
		['Chain ID', String(bundle.chainId)],
		['Block', BigInt(bundle.block.height ?? bundle.block.number).toString()],
		...(bundle.transactionHash ? [/** @type {const} */ (['Hash', bundle.transactionHash])] : []),
		['From', bundle.transaction.from],
		['To', bundle.transaction.to ?? 'contract creation'],
		['Rules', bundle.hardfork],
		...(bundle.receiptMatch ? [/** @type {const} */ (['Receipt check', bundle.receiptMatch.detail])] : []),
		['Accounts stored', String(Object.keys(bundle.state).length)],
		['Digest', bundle.digest],
	]
	return pageTemplate({ facts, replayJson: JSON.stringify(bundle), engineBase64: engine.toString('base64'), runtime })
}
