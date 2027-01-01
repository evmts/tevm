import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** Bundle the unmodified @tevm/viem and @tevm/actions sources from this checkout. */
export async function loadOriginal() {
	const at = (path) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
	const result = await build({
		entryPoints: [at('extensions/viem/src/index.js')],
		alias: { '@tevm/actions': at('packages/actions/src/index.js') },
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'browser',
		logLevel: 'error',
		tsconfigRaw: '{}',
	})
	return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
}
