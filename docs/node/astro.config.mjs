// @ts-check
import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'
import starlightLinksValidator from 'starlight-links-validator'

const site =
	process.env.VERCEL_ENV === 'production'
		? 'https://www.tevm.sh'
		: process.env.VERCEL_URL
			? `https://${process.env.VERCEL_URL}`
			: 'https://www.tevm.sh'

export default defineConfig({
	site,
	integrations: [
		starlight({
			title: 'TEVM',
			description:
				'In-process Ethereum execution for Node.js and browsers — powered by ZEVM, Voltaire, and Guillotine Mini with viem-native APIs, HTTP/WS/IPC servers, and Solidity bundler plugins.',
			favicon: '/tevm-logo-dark.png',
			logo: {
				light: './src/assets/tevm-logo-light.png',
				dark: './src/assets/tevm-logo-dark.png',
				alt: 'TEVM',
			},
			lastUpdated: true,
			editLink: {
				baseUrl: 'https://github.com/evmts/tevm/edit/main/docs/node/',
			},
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/evmts/tevm' },
				{ icon: 'x.com', label: 'X', href: 'https://x.com/tevmtools' },
				{ icon: 'telegram', label: 'Telegram', href: 'https://t.me/+ANThR9bHDLAwMjUx' },
			],
			head: [
				{ tag: 'meta', attrs: { property: 'og:image', content: 'https://www.tevm.sh/social.png' } },
				{ tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' } },
				{ tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
				{ tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
				{ tag: 'meta', attrs: { property: 'og:image:alt', content: 'Tevm — Ethereum embedded in TypeScript' } },
				{ tag: 'meta', attrs: { name: 'twitter:image', content: 'https://www.tevm.sh/social.png' } },
				{ tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'Tevm — Ethereum embedded in TypeScript' } },
				{
					tag: 'link',
					attrs: {
						rel: 'alternate',
						type: 'text/plain',
						href: '/llms.txt',
						title: 'LLM Documentation Index',
					},
				},
			],
			customCss: ['./src/styles/custom.css'],
			plugins: [
				starlightLinksValidator({
					exclude: ['/llms.txt', '/llms-full.txt', '/wiki/**'],
				}),
			],
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'Quickstart', slug: 'start/quickstart' },
						{ label: 'Browsers & WebAssembly', slug: 'start/browsers-and-wasm' },
						{ label: 'Tutorial: Viem', slug: 'start/viem' },
						{ label: 'Tutorial: Ethers v6', slug: 'start/ethers' },
						{ label: 'Tutorial: Solidity bundler', slug: 'start/solidity-bundler' },
					],
				},
				{
					label: 'Guides',
					items: [
						{ label: 'Forking upstream chains', slug: 'guides/forking' },
						{ label: 'Mining & block production', slug: 'guides/mining-and-blocks' },
						{ label: 'Accounts, storage & snapshots', slug: 'guides/state-and-snapshots' },
						{ label: 'Testing with Vitest', slug: 'guides/testing-with-vitest' },
						{ label: 'HTTP, WebSocket & IPC server', slug: 'guides/json-rpc-server' },
						{ label: 'Tracing, console.log & events', slug: 'guides/tracing-and-events' },
						{ label: 'MCP server for AI agents', slug: 'guides/mcp-server' },
						{ label: 'Browser trace viewer', slug: 'guides/debugger-ui' },
						{ label: 'Post-quantum & EIP-8141', slug: 'guides/post-quantum' },
						{ label: 'Migrating from JS engine', slug: 'guides/migration' },
					],
				},
				{
					label: 'Concepts',
					items: [
						{ label: 'What is TEVM?', slug: 'concepts/what-is-tevm' },
						{ label: 'Architecture', slug: 'concepts/architecture' },
						{ label: 'Runtime model & hardforks', slug: 'concepts/runtime-and-hardforks' },
					],
				},
				{
					label: 'Reference',
					items: [
						{ label: 'Package overview', slug: 'reference/overview' },
						{ label: 'Memory client (@tevm/memory-client)', slug: 'reference/memory-client' },
						{ label: 'Engine API (@tevm/node)', slug: 'reference/engine' },
						{ label: 'Actions (@tevm/actions)', slug: 'reference/actions' },
						{ label: 'JSON-RPC', slug: 'reference/json-rpc' },
						{ label: 'Server & HTTP client', slug: 'reference/server' },
						{ label: 'Supporting packages', slug: 'reference/packages' },
						{ label: 'Bundler plugins', slug: 'reference/bundler' },
						{ label: 'CLI', slug: 'reference/cli' },
					],
				},
				{
					label: 'Ecosystem',
					collapsed: true,
					items: [
						{ label: 'Voltaire (Primitives)', link: 'https://voltaire.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'Guillotine EVM', link: 'https://guillotine.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'Guillotine Mini', link: 'https://mini.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'ZEVM Node', link: 'https://zevm.sh', attrs: { target: '_blank' } },
						{ label: 'tevm-effect (Effect 4)', link: 'https://github.com/evmts/tevm-effect', attrs: { target: '_blank' } },
						{ label: 'Stax Framework', link: 'https://github.com/evmts/stax', attrs: { target: '_blank' } },
						{ label: 'Tevm Games', link: 'https://games.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'Bundler Docs', link: 'https://bundler.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'CLI Docs', link: 'https://cli.tevm.sh', attrs: { target: '_blank' } },
						{ label: 'llms.txt', link: '/llms.txt' },
						{ label: 'llms-full.txt', link: '/llms-full.txt' },
						{ label: 'Smithers Factory (CI)', link: 'https://smithers.sh/evmts/tevm', attrs: { target: '_blank' } },
					],
				},
			],
		}),
	],
})
