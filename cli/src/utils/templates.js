import { isViemAction } from './clients.js'

/**
 * Serialize prepared action parameters as safe, editable TypeScript literals.
 * @param {unknown} value
 * @returns {string}
 */
function literal(value) {
	if (typeof value === 'bigint') return `${value}n`
	if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`
	if (value && typeof value === 'object')
		return `{ ${Object.entries(value)
			.map(([key, item]) => `${key === '__proto__' ? '["__proto__"]' : JSON.stringify(key)}: ${literal(item)}`)
			.join(', ')} }`
	return value === undefined ? 'undefined' : JSON.stringify(value)
}

/**
 * Create an editor script against the same installed native host as this CLI.
 * @param {string} actionName
 * @param {Record<string, unknown>} options
 * @param {unknown} params Prepared action parameters, including ABI and bigint values.
 */
export function generateTemplates(actionName, options, params) {
	const useLocal = options['local'] === true
	const session =
		typeof options['session'] === 'string' && options['session'].length > 0 ? options['session'] : undefined
	const rpcUrl =
		typeof options['rpc'] === 'string' && options['rpc'].length > 0 ? options['rpc'] : 'http://localhost:8545'
	const viem = isViemAction(actionName) && !useLocal && !session

	/** @type {Record<string, string>} */
	const names = {
		call: 'tevmCall',
		contract: 'tevmContract',
		deploy: 'tevmDeploy',
		'get-account': 'tevmGetAccount',
		'set-account': 'tevmSetAccount',
		'dump-state': 'tevmDumpState',
		'load-state': 'tevmLoadState',
		mine: 'tevmMine',
	}
	const method = names[actionName] ?? actionName

	const setup = viem
		? [
				"import { getCommonByChainId } from '@tevm/common'",
				"import { createPublicClient, http } from 'viem'",
				`const transport = http(${JSON.stringify(rpcUrl)})`,
				'const chainId = await createPublicClient({ transport }).getChainId()',
				'const chain = getCommonByChainId(chainId)',
				'const client = createPublicClient({ ...(chain ? { chain } : {}), transport })',
			].join('\n')
		: [
				"import { createMemoryClient } from '@tevm/memory-client'",
				`const client = createMemoryClient(${useLocal ? '{}' : `{ fork: { url: ${JSON.stringify(rpcUrl)} } }`})`,
				'await client.tevmReady()',
			].join('\n')

	const argument = method === 'tevmDumpState' ? '' : method === 'tevmLoadState' ? 'params.state' : 'params'
	return {
		scriptTemplate: `${setup}\nconst params = ${literal(params)}\ntry {\n  const result = await client[${JSON.stringify(method)}](${argument})\n  console.log(JSON.stringify(result, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2))\n} finally {\n${viem ? '' : '  await client.tevmClose()\n'}}\n`,
		packageJson: JSON.stringify({ name: 'tevm-native-script', private: true, type: 'module' }, null, 2),
		tsconfigTemplate: JSON.stringify(
			{
				compilerOptions: {
					target: 'ES2022',
					module: 'NodeNext',
					moduleResolution: 'NodeNext',
					noEmit: true,
					skipLibCheck: true,
				},
			},
			null,
			2,
		),
		readmeContent:
			'# Native TEVM script\n\nEdit script.ts, save and close the editor. Dependencies are linked to this CLI installation, so execution uses the same native ZEVM addon. No registry engine is installed.\n',
	}
}
