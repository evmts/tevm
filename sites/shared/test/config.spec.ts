import { afterEach, expect, test, vi } from 'vitest'
import { createDocsConfig, type DocsSiteId, getDocsSite } from '../src/config'

// Keep expected public destinations independent of the registry used by the builder.
const sites = {
	core: ['tevm core', 'https://node.tevm.sh'],
	test: ['tevm test', 'https://test.tevm.sh'],
	bundlers: ['bundler plugins', 'https://bundlers.tevm.sh'],
	lsp: ['LSP / ts-plugin', 'https://lsp.tevm.sh'],
	zevm: ['zevm', 'https://docs.zevm.sh'],
	ethers: ['ethers client', 'https://ethers.tevm.sh'],
	voltaire: ['voltaire', 'https://voltaire.tevm.sh'],
} satisfies Record<DocsSiteId, [string, string]>

const hosts = [
	[undefined, undefined],
	['', undefined],
	['docs-pr-42.vercel.app', 'https://docs-pr-42.vercel.app'],
	['localhost:4173', 'https://localhost:4173'],
] as const

afterEach(() => {
	vi.unstubAllEnvs()
})

test.each(Object.keys(sites) as DocsSiteId[])('%s uses its canonical URL only in production', (siteId) => {
	const [title, canonical] = sites[siteId]
	for (const [host, preview] of hosts) {
		vi.stubEnv('VERCEL_URL', host)
		for (const [env, baseUrl] of [
			['production', canonical],
			['preview', preview],
			['development', preview],
			['Production', preview],
			['', preview],
			[undefined, preview],
		] as const) {
			vi.stubEnv('VERCEL_ENV', env)
			const config = createDocsConfig({ siteId, description: '', sidebar: [], topNav: [] })
			expect(config, `VERCEL_ENV=${env}, VERCEL_URL=${host}`).toMatchObject({
				baseUrl,
				title,
				titleTemplate: `%s · ${title}`,
				editLink: { link: `https://github.com/evmts/tevm/edit/main/sites/${siteId}/pages/:path` },
			})
		}
	}
})

test.each(['', 'Core', 'core '])('rejects the unknown site ID "%s" at runtime', (id) => {
	const siteId = id as DocsSiteId
	const error = new Error(`Unknown documentation site: ${id}`)
	expect(() => getDocsSite(siteId)).toThrow(error)
	expect(() => createDocsConfig({ siteId, description: '', sidebar: [], topNav: [] })).toThrow(error)
})

test.each([
	['index', 2],
	['guides/index', 1],
	['indexing', 1],
	['getting-started', 2],
	['guides/getting-started/install', 2],
	['getting-started/getting-started', 2],
	['Getting-Started', 1],
	['getting_started', 1],
	['', 1],
] as const)('search gives "%s" a boost of %i', (documentId, boost) => {
	const { search } = createDocsConfig({ siteId: 'core', description: '', sidebar: [], topNav: [] })
	expect(search.query.boostDocument(documentId)).toBe(boost)
})
