import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { contracts, startUpstream } from '../__fixtures__/upstream.js'
import { createSessionManager } from '../createSessionManager.js'
import { executeTool } from '../executeTool.js'
import { runCli } from '../runCli.js'
import { createReplayStore } from './createReplayStore.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { pageTemplate } from './pageTemplate.js'
import { parseReplay } from './parseReplay.js'
import { renderReplayPage } from './renderReplayPage.js'
import { replayDigest } from './replayDigest.js'
import { runReplay } from './runReplay.js'

let chain: Awaited<ReturnType<typeof startUpstream>>
let root: string
let replayId: string
let hash: string
const sessions = createSessionManager()
const tool = (name: string, args: Record<string, unknown>): Promise<any> =>
	executeTool(name, args, sessions, { allowedProjectRoots: [root] })

beforeAll(async () => {
	chain = await startUpstream()
	hash = await chain.fail(chain.router, chain.encode('Router', 'redeemVia', [chain.vault, 7n]))
	root = mkdtempSync(join(tmpdir(), 'tevm-replay-'))
	replayId = (await tool('evm_explain_revert', { url: chain.url, transactionHash: hash, abiLookup: 'none' })).replayId
})
afterAll(async () => {
	await sessions.closeAll()
	await chain.close()
	rmSync(root, { recursive: true })
})

const readBundle = async () => {
	await tool('evm_export_replay', { replayId, path: 'base.json', overwrite: true })
	return JSON.parse(readFileSync(join(root, 'base.json'), 'utf8'))
}
const resign = async (bundle: any) => JSON.stringify({ ...bundle, digest: await replayDigest(bundle) })

describe('exported replays', () => {
	it('reproduces the failure without the endpoint and without any network call', async () => {
		const saved = await tool('evm_export_replay', { replayId, path: 'revert.json' })
		expect(readFileSync(saved.path, 'utf8')).not.toContain('secret-api-key-123')
		const before = chain.state.requests.length
		const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network used'))
		try {
			expect(await tool('evm_run_replay', { path: 'revert.json' })).toMatchObject({
				reproduced: true,
				status: 'reverted',
				transactionHash: hash,
				networkRequests: 0,
			})
			expect(network).not.toHaveBeenCalled()
		} finally {
			network.mockRestore()
		}
		expect(chain.state.requests.length).toBe(before)
	})

	it('stores only the accounts and slots that the call needs', async () => {
		const { state } = await readBundle()
		expect(Object.keys(state)).toEqual(expect.arrayContaining([chain.router, chain.vault]))
		expect(state).not.toHaveProperty(chain.proxy)
		expect(Object.keys(state[chain.vault].storage)).toHaveLength(1)
	})

	it('detects an edited file', async () => {
		const bundle = await readBundle()
		bundle.transaction.value = '0x1'
		await expect(parseReplay(JSON.stringify(bundle))).rejects.toThrow(/digest mismatch/)
	})

	it('reports a different result instead of trusting the recorded one', async () => {
		const bundle = await readBundle()
		bundle.expected.gasUsed = '0x1'
		const result = await runReplay(await parseReplay(await resign(bundle)), await loadEngineWasm())
		expect(result.reproduced).toBe(false)
		expect(result.differences[0]).toMatch(/^gasUsed: expected 0x1/)
	})

	it('reports missing state instead of reading it as zero', async () => {
		const bundle = await readBundle()
		bundle.state[chain.vault].storage = {}
		const result = await runReplay(await parseReplay(await resign(bundle)), await loadEngineWasm())
		expect(result.reproduced).toBe(false)
		expect(result.missing[0]).toMatch(new RegExp(`storage ${chain.vault}`, 'i'))
	})

	it('answers a what-if question from the recorded state', async () => {
		const bundle = await parseReplay(await resign(await readBundle()))
		const { outcome } = await runReplay(bundle, await loadEngineWasm(), { gas: '0x7000' })
		expect(outcome).toMatchObject({ status: 'reverted', gasUsed: '0x7000' })
	})

	it.each([
		['not json', /not JSON/],
		['{}', /not a Tevm replay/],
		['null', /not a Tevm replay/],
		['{"format":"tevm-replay","version":2}', /version 2 is not supported/],
		['{"format":"tevm-replay","version":1}', /invalid at generator/],
	])('rejects %s', async (text, message) => {
		await expect(parseReplay(text)).rejects.toThrow(message)
	})

	it('never reports a mutated replay as reproduced unless the execution is unchanged', async () => {
		const original = await readBundle()
		const wasm = await loadEngineWasm()
		let seed = 0x5eed
		const random = (limit: number) => {
			seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
			return (seed >>> 8) % limit
		}
		const flip = (hex: string) => {
			const at = 2 + random(Math.max(1, hex.length - 2))
			return hex.length < 3 ? hex : `${hex.slice(0, at)}${'0123456789abcdef'[random(16)]}${hex.slice(at + 1)}`
		}
		for (let round = 0; round < 60; round++) {
			const bundle = structuredClone(original)
			const accounts = Object.values(bundle.state) as any[]
			const account = accounts[random(accounts.length)]
			const kind = random(4)
			if (kind === 0) account.code = flip(account.code)
			if (kind === 1) bundle.transaction.data = flip(bundle.transaction.data)
			if (kind === 2) bundle.expected.returnData = flip(bundle.expected.returnData)
			if (kind === 3)
				for (const slot of Object.keys(account.storage)) account.storage[slot] = flip(account.storage[slot])
			const result = await runReplay(await parseReplay(await resign(bundle)), wasm)
			const same = JSON.stringify(result.outcome).toLowerCase() === JSON.stringify(bundle.expected).toLowerCase()
			expect(result.reproduced).toBe(same && result.missing.length === 0)
		}
	})
})

describe('export paths', () => {
	it('keeps an existing file unless overwrite is set', async () => {
		writeFileSync(join(root, 'mine.json'), 'keep')
		await expect(tool('evm_export_replay', { replayId, path: 'mine.json' })).rejects.toThrow(/already exists/)
		expect(readFileSync(join(root, 'mine.json'), 'utf8')).toBe('keep')
	})

	it('leaves no draft behind when the target is a directory', async () => {
		mkdirSync(join(root, 'folder.json'))
		await expect(tool('evm_export_replay', { replayId, path: 'folder.json', overwrite: true })).rejects.toThrow(
			/folder\.json is a directory/,
		)
		expect(readdirSync(root).filter((name) => name.endsWith('.tmp'))).toEqual([])
	})

	it('quotes the replay command for a shell and leaves only the finished file', async () => {
		const { run } = await tool('evm_export_replay', { replayId, path: "it's $(date).json" })
		expect(run).toBe(`npx -y @tevm/mcp replay '${relative(process.cwd(), join(root, "it'\\''s $(date).json"))}'`)
		expect(readdirSync(root).filter((name) => name.endsWith('.tmp'))).toEqual([])
	})

	it('refuses paths outside the allowed root, including symlinks', async () => {
		const outside = mkdtempSync(join(tmpdir(), 'tevm-outside-'))
		symlinkSync(outside, join(root, 'link'))
		symlinkSync(join(outside, 'target.json'), join(root, 'dangling.json'))
		for (const path of ['../escape.json', join(outside, 'a.json'), 'link/a.json'])
			await expect(tool('evm_export_replay', { replayId, path })).rejects.toThrow(/outside the allowed roots/)
		await expect(tool('evm_export_replay', { replayId, path: 'dangling.json', overwrite: true })).rejects.toThrow(
			/broken symlink/,
		)
		expect(() => readFileSync(join(outside, 'target.json'))).toThrow()
		await expect(tool('evm_run_replay', { path: '/etc/hosts' })).rejects.toThrow(/outside the allowed roots/)
		rmSync(outside, { recursive: true })
	})

	it('explains unknown IDs, wrong suffixes and missing directories', async () => {
		await expect(tool('evm_run_replay', { path: 'none.json' })).rejects.toThrow(/^none\.json does not exist\.$/)
		await expect(tool('evm_export_replay', { replayId: '0'.repeat(16), path: 'a.json' })).rejects.toThrow(
			/Call evm_explain_revert again/,
		)
		await expect(tool('evm_export_replay', { replayId, path: 'a.html' })).rejects.toThrow(/must end in \.json/)
		await expect(tool('evm_export_replay', { replayId, path: 'none/a.json' })).rejects.toThrow(
			/directory .* does not exist/,
		)
	})

	it('drops the oldest replay when the store is full', async () => {
		const store = createReplayStore(2)
		const bundle = await readBundle()
		const ids = ['a', 'b', 'c'].map((fill) => store.add({ ...bundle, digest: `sha256:${fill.repeat(64)}` }))
		expect(() => store.get(ids[0]!)).toThrow(/Unknown replayId/)
		expect(store.get(ids[2]!).digest).toContain('ccc')
	})
})

it('keeps hostile text out of the page markup', () => {
	const page = pageTemplate({
		facts: [['Hash', '<img src=x onerror=alert(1)>']],
		replayJson: JSON.stringify({ note: '</script><script>alert(1)</script>' }),
		engineBase64: 'AAAA',
		runtime: 'const text = "</script>"',
	})
	expect(page).not.toContain('<img')
	expect(page.match(/<\/script>/g)).toHaveLength(3)
	expect(page).toContain("default-src 'none'")
	expect(page).not.toContain('connect-src')
})

it('embeds the page script, the engine and the replay in one file', async () => {
	const scripts = mkdtempSync(join(tmpdir(), 'tevm-page-'))
	await expect(renderReplayPage(await readBundle(), [scripts])).rejects.toThrow(/page script is missing/)
	writeFileSync(join(scripts, 'replay-page.global.js'), 'run("marker")\n//# sourceMappingURL=x.map\n')
	const page = await renderReplayPage(await readBundle(), [scripts])
	expect(page).toContain('run("marker")')
	expect(page).not.toContain('sourceMappingURL')
	const engine = /id="engine">([^<]+)</.exec(page)![1]!
	expect(gunzipSync(Buffer.from(engine, 'base64')).subarray(0, 4)).toEqual(Buffer.from('\0asm'))
	expect(page).toContain(`<dd>${hash}</dd>`)
	rmSync(scripts, { recursive: true })
})

describe('command line', () => {
	let output: string[]
	const cli = (...args: string[]) => runCli(args, { out: (text) => output.push(text), env: { ETH_RPC_URL: chain.url } })
	beforeEach(() => {
		output = []
	})

	it('explains a transaction, saves it and replays it', async () => {
		const file = join(root, 'cli.json')
		expect(await cli('explain', hash, '--no-lookup', '--out', file)).toBe(0)
		expect(output.join('\n')).toMatch(/Call path[\s\S]+✗ CALL[\s\S]+Tested changes[\s\S]+Saved /)
		expect(await cli('replay', file)).toBe(0)
		expect(output.at(-1)).toMatch(/^Reproduced offline/)
	})

	it('rejects an unusable output path before it calls the endpoint', async () => {
		const taken = join(root, 'taken.json')
		writeFileSync(taken, 'keep')
		const before = chain.state.requests.length
		await expect(cli('explain', hash, '--out', taken)).rejects.toThrow(/taken\.json already exists\. Pass --force/)
		await expect(cli('explain', hash, '--out', join(root, 'none', 'a.json'))).rejects.toThrow(/does not exist/)
		expect(chain.state.requests.length).toBe(before)
		expect(await cli('explain', hash, '--no-lookup', '--out', taken, '--force')).toBe(0)
		expect(readFileSync(taken, 'utf8')).toContain('tevm-replay')
	})

	it('saves once when two output paths name the same file', async () => {
		const file = join(root, 'twice.json')
		const other = `${root}/./twice.json`
		expect(await cli('explain', hash, '--no-lookup', '--out', file, '--out', other)).toBe(0)
		expect(output.join('\n').match(/Saved /g)).toHaveLength(1)
	})

	it('prints the explanation when the file cannot be saved', async () => {
		const late = join(root, 'late.json')
		chain.state.intercept = () => {
			writeFileSync(late, 'keep')
			return undefined
		}
		try {
			await expect(cli('explain', hash, '--no-lookup', '--out', late)).rejects.toThrow(/already exists/)
		} finally {
			chain.state.intercept = undefined
		}
		expect(output.join('\n')).toContain('Call path')
		expect(readFileSync(late, 'utf8')).toBe('keep')
	})

	it('keeps the names from --abi in the file', async () => {
		const [abi, file] = [join(root, 'abi.json'), join(root, 'named.json')]
		writeFileSync(abi, JSON.stringify(contracts.Vault.abi))
		expect(await cli('explain', hash, '--no-lookup', '--abi', abi, '--out', file)).toBe(0)
		expect(await cli('replay', file)).toBe(0)
		expect(output.at(-1)).toContain('.redeem: InsufficientShares(')
	})

	it('says when the exported run did not match the chain', async () => {
		const file = join(root, 'unsure.json')
		chain.state.intercept = async (method, _params, run) =>
			method === 'eth_getTransactionReceipt'
				? { body: { result: { ...((await run()) as object), gasUsed: '0x5208' } } }
				: undefined
		try {
			await cli('explain', hash, '--no-lookup', '--out', file)
		} finally {
			chain.state.intercept = undefined
		}
		expect(await cli('replay', file)).toBe(0)
		expect(output.at(-1)).toMatch(/When exported: Status matches the receipt\. Gas used differs/)
	})

	it('returns 1 when a replay differs', async () => {
		const bundle = await readBundle()
		bundle.expected.status = 'success'
		const file = join(root, 'wrong.json')
		writeFileSync(file, await resign(bundle))
		expect(await cli('replay', file, '--json')).toBe(1)
		expect(JSON.parse(output[0]!)).toMatchObject({ reproduced: false })
	})

	it('names a missing file or a directory', async () => {
		await expect(cli('replay', join(root, 'none.json'))).rejects.toThrow(/none\.json does not exist\./)
		await expect(cli('replay', root)).rejects.toThrow(/is a directory\./)
	})

	it('prints help and version', async () => {
		expect(await cli('--help')).toBe(0)
		expect(await cli('explain', '--help')).toBe(0)
		expect(await cli('--version')).toBe(0)
		expect(output[0]).toContain('tevm-mcp explain <hash> --rpc <url>')
	})

	it.each([
		[['explain'], /Pass one transaction hash/],
		[['explain', '0x1', '--out', 'a.txt'], /must end in/],
		[['replay'], /Pass one file/],
		[['unknown'], /Unknown command/],
		[['--tools', 'some'], /must be all or replay/],
	])('rejects %j', async (args, message) => {
		await expect(cli(...args)).rejects.toThrow(message)
	})
})
