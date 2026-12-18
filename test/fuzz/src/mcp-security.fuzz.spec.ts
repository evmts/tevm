import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createSessionManager } from '@tevm/mcp'
import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createImportResolver } from '../../../packages/mcp/src/createImportResolver.js'
import { loadProjectRemappings } from '../../../packages/mcp/src/loadProjectRemappings.js'
import { resolveProjectRoot } from '../../../packages/mcp/src/resolveProjectRoot.js'
import { validateForkUrl } from '../../../packages/mcp/src/validateForkUrl.js'
import { fcParams } from './config.js'

const privateIpv4TupleArb = fc.oneof(
	fc.tuple(
		fc.constant(0),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
	),
	fc.tuple(
		fc.constant(10),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
	),
	fc.tuple(
		fc.constant(100),
		fc.integer({ min: 64, max: 127 }),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
	),
	fc.tuple(
		fc.constant(127),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
	),
	fc.tuple(fc.constant(169), fc.constant(254), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
	fc.tuple(
		fc.constant(172),
		fc.integer({ min: 16, max: 31 }),
		fc.integer({ min: 0, max: 255 }),
		fc.integer({ min: 0, max: 255 }),
	),
	fc.tuple(fc.constant(192), fc.constant(168), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
)

const ipv4ToUint32 = ([a, b, c, d]: [number, number, number, number]): number =>
	((a << 24) | (b << 16) | (c << 8) | d) >>> 0

describe('@tevm/mcp SSRF, import resolver, projectRoot, and Foundry remapping security fuzzing', () => {
	let sandboxBase: string
	let projectDir: string
	let outsideDir: string

	beforeAll(() => {
		sandboxBase = realpathSync(mkdtempSync(join(tmpdir(), 'tevm-mcp-fuzz-')))
		projectDir = join(sandboxBase, 'project')
		outsideDir = join(sandboxBase, 'outside')
		mkdirSync(join(projectDir, 'contracts'), { recursive: true })
		mkdirSync(join(projectDir, 'node_modules', 'pkg'), { recursive: true })
		mkdirSync(outsideDir, { recursive: true })
		writeFileSync(join(projectDir, 'contracts', 'Safe.sol'), 'pragma solidity ^0.8.0; contract Safe {}')
		writeFileSync(join(projectDir, 'node_modules', 'pkg', 'Lib.sol'), 'pragma solidity ^0.8.0; library Lib {}')
		writeFileSync(join(projectDir, '.env'), 'SECRET=topsecret')
		writeFileSync(join(outsideDir, 'Escape.sol'), 'pragma solidity ^0.8.0; contract Escape {}')
		writeFileSync(join(outsideDir, 'secret.txt'), 'OUTSIDE_SECRET')
		symlinkSync(join(outsideDir, 'Escape.sol'), join(projectDir, 'contracts', 'SymlinkEscape.sol'))
		symlinkSync(join(outsideDir, 'secret.txt'), join(projectDir, 'contracts', 'SymlinkSecret.sol'))
		symlinkSync(outsideDir, join(projectDir, 'escaped-dir'))
	})

	afterAll(() => {
		rmSync(sandboxBase, { recursive: true, force: true })
	})

	it('fuzz: validateForkUrl blocks all private IPv4 encodings (dotted, int, hex, IPv4-mapped IPv6, NAT64) when private URLs are disabled', async () => {
		const encodingArb = fc.constantFrom('dotted', 'uint32', 'hex', 'ipv6-mapped-dotted', 'ipv6-mapped-hex', 'nat64')
		await fc.assert(
			fc.property(
				fc.constantFrom('http', 'https'),
				privateIpv4TupleArb,
				encodingArb,
				fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
				(scheme, octets, encoding, port) => {
					const [a, b, c, d] = octets
					const dotted = `${a}.${b}.${c}.${d}`
					const hi = ((a << 8) | b).toString(16)
					const lo = ((c << 8) | d).toString(16)
					const host =
						encoding === 'dotted'
							? dotted
							: encoding === 'uint32'
								? String(ipv4ToUint32(octets))
								: encoding === 'hex'
									? `0x${ipv4ToUint32(octets).toString(16).padStart(8, '0')}`
									: encoding === 'ipv6-mapped-dotted'
										? `[::ffff:${dotted}]`
										: encoding === 'ipv6-mapped-hex'
											? `[::ffff:${hi}:${lo}]`
											: `[64:ff9b::${hi}:${lo}]`
					const url = `${scheme}://${host}${port ? `:${port}` : ''}/rpc`
					expect(() => validateForkUrl(url, { allowPrivateForkUrls: false })).toThrow(/blocked/)
				},
			),
			fcParams('pure', { numRuns: 300 }),
		)
	})

	it('fuzz: validateForkUrl always blocks cloud metadata endpoints (even when allowPrivateForkUrls=true), credentials, fragments, and non-HTTP schemes', async () => {
		const metadataUrlArb = fc.constantFrom(
			'http://169.254.169.254/latest/meta-data/',
			'http://169.254.170.2/v2/credentials',
			'http://0xa9fea9fe/latest/meta-data/',
			'http://2852039166/latest/meta-data/',
			'http://[::ffff:169.254.169.254]/latest/meta-data/',
			'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
			'http://[0:0:0:0:0:ffff:169.254.169.254]/latest/meta-data/',
			'http://[64:ff9b::169.254.169.254]/latest/meta-data/',
			'http://[64:ff9b::a9fe:a9fe]/latest/meta-data/',
			'http://[fd00:ec2::254]/latest/meta-data/',
			'http://metadata.google.internal/computeMetadata/v1/',
			'http://metadata.google.internal./computeMetadata/v1/',
			'https://METADATA.GOOG/computeMetadata/v1/',
		)
		await fc.assert(
			fc.property(metadataUrlArb, fc.boolean(), (url, allowPrivateForkUrls) => {
				expect(() => validateForkUrl(url, { allowPrivateForkUrls })).toThrow(/metadata/)
			}),
			fcParams('pure', { numRuns: 100 }),
		)

		const safeCredToken = fc.stringMatching(/^[a-zA-Z0-9_-]{1,12}$/)
		await fc.assert(
			fc.property(safeCredToken, safeCredToken, (user, pass) => {
				expect(() =>
					validateForkUrl(`https://${user}:${pass}@eth.llamarpc.com`, { allowPrivateForkUrls: true }),
				).toThrow(/credentials/)
				expect(() => validateForkUrl(`https://eth.llamarpc.com/#${user}`, { allowPrivateForkUrls: true })).toThrow(
					/fragments/,
				)
			}),
			fcParams('pure', { numRuns: 100 }),
		)

		const badSchemeArb = fc.constantFrom('file', 'ftp', 'ws', 'wss', 'gopher', 'data', 'javascript')
		await fc.assert(
			fc.property(badSchemeArb, (scheme) => {
				expect(() => validateForkUrl(`${scheme}://eth.llamarpc.com/rpc`, { allowPrivateForkUrls: true })).toThrow(
					/http or https/,
				)
			}),
			fcParams('pure', { numRuns: 50 }),
		)

		const labelArb = fc.stringMatching(/^[a-z][a-z0-9-]{1,10}$/)
		const restrictedManager = createSessionManager({ allowPrivateForkUrls: false })
		await fc.assert(
			fc.property(labelArb, labelArb, (allowed, other) => {
				fc.pre(allowed !== other)
				const allowSet = new Set([`${allowed}.rpc.example`])
				expect(() =>
					validateForkUrl(`https://${allowed}.rpc.example/v1`, {
						allowPrivateForkUrls: false,
						allowedForkHosts: allowSet,
					}),
				).not.toThrow()
				expect(() =>
					validateForkUrl(`https://${other}.rpc.example/v1`, {
						allowPrivateForkUrls: false,
						allowedForkHosts: allowSet,
					}),
				).toThrow(/allowedForkHosts/)
			}),
			fcParams('pure', { numRuns: 120 }),
		)

		await fc.assert(
			fc.asyncProperty(metadataUrlArb, async (url) => {
				await expect(restrictedManager.createFork({ url })).rejects.toThrow(/metadata/)
			}),
			fcParams('pure', { numRuns: 30 }),
		)
	})

	it('fuzz: createImportResolver never reads non-.sol files, symlink escapes, or path-traversal targets', async () => {
		const resolver = createImportResolver(projectDir)
		expect(resolver('contracts/Safe.sol')).toEqual({ contents: 'pragma solidity ^0.8.0; contract Safe {}' })
		expect(resolver('pkg/Lib.sol')).toEqual({ contents: 'pragma solidity ^0.8.0; library Lib {}' })

		const hostileImportArb = fc.oneof(
			fc.constantFrom(
				'.env',
				'contracts/SymlinkEscape.sol',
				'contracts/SymlinkSecret.sol',
				'../outside/Escape.sol',
				'../../etc/passwd',
				'../outside/secret.txt',
				join(outsideDir, 'Escape.sol'),
				'escaped-dir/Escape.sol',
				'contracts/Safe.sol.bak',
				'contracts/Safe.sol\0.txt',
			),
			fc
				.array(fc.constantFrom('..', '.', 'outside', 'etc', 'contracts', 'pkg'), { minLength: 1, maxLength: 6 })
				.map((segs) => `${segs.join('/')}/Escape.sol`),
			fc.string({ maxLength: 48 }).filter((s) => !s.endsWith('.sol')),
		)

		await fc.assert(
			fc.property(hostileImportArb, (importPath) => {
				const resolved = resolver(importPath)
				expect('error' in resolved).toBe(true)
				expect('contents' in resolved).toBe(false)
			}),
			fcParams('pure', { numRuns: 200 }),
		)
	})

	it('fuzz: resolveProjectRoot rejects relative paths, traversal escapes, symlinks outside allowedRoots, and non-directories', async () => {
		expect(resolveProjectRoot(projectDir, [projectDir])).toBe(projectDir)
		expect(resolveProjectRoot(join(projectDir, 'contracts'), [projectDir])).toBe(join(projectDir, 'contracts'))

		const badRootArb = fc.oneof(
			fc.constantFrom(
				'relative/path',
				'.',
				'..',
				outsideDir,
				join(projectDir, '..', 'outside'),
				join(projectDir, 'escaped-dir'),
				join(projectDir, 'contracts', 'Safe.sol'),
				join(projectDir, '..', 'does-not-exist-oracle'),
			),
			fc.stringMatching(/^[a-zA-Z0-9_-]{1,12}$/).map((segment) => resolve(projectDir, '..', segment)),
		)

		await fc.assert(
			fc.property(badRootArb, (candidate) => {
				expect(() => resolveProjectRoot(candidate, [projectDir])).toThrow()
			}),
			fcParams('pure', { numRuns: 100 }),
		)
	})

	it('fuzz: loadProjectRemappings safely parses arbitrary foundry.toml / remappings.txt and rejects symlink escapes', async () => {
		const prefixArb = fc.stringMatching(/^@[a-z]{2,8}\/$/)
		const targetArb = fc.stringMatching(/^lib\/[a-z]{2,8}\/src\/$/)
		const commentArb = fc.stringMatching(/^[a-zA-Z0-9 _\-"'[\]=]{0,24}$/)

		await fc.assert(
			fc.property(
				fc.array(fc.tuple(prefixArb, targetArb, commentArb), { minLength: 0, maxLength: 4 }),
				fc.array(fc.tuple(prefixArb, targetArb), { minLength: 0, maxLength: 4 }),
				(tomlEntries, txtEntries) => {
					const dir = realpathSync(mkdtempSync(join(sandboxBase, 'remap-')))
					try {
						const tomlRemaps = tomlEntries.map(([p, t, c]) => `  "${p}=${t}", # ${c}`).join('\n')
						writeFileSync(
							join(dir, 'foundry.toml'),
							`[profile.default]\nremappings = [\n${tomlRemaps}\n]\n\n[profile.other]\nremappings = ["ignored/=lib/ignored/"]\n`,
						)
						const txtLines = ['# header comment', ...txtEntries.map(([p, t]) => `${p}=${t}`), ''].join('\n')
						writeFileSync(join(dir, 'remappings.txt'), txtLines)

						const loaded = loadProjectRemappings(dir)
						const expected = [...tomlEntries.map(([p, t]) => `${p}=${t}`), ...txtEntries.map(([p, t]) => `${p}=${t}`)]
						expect(loaded).toEqual(expected)
					} finally {
						rmSync(dir, { recursive: true, force: true })
					}
				},
			),
			fcParams('io', { numRuns: 40 }),
		)

		// Symlinked foundry.toml pointing outside projectRoot must throw.
		const escapedProj = realpathSync(mkdtempSync(join(sandboxBase, 'remap-sym-')))
		try {
			symlinkSync(join(outsideDir, 'secret.txt'), join(escapedProj, 'foundry.toml'))
			expect(() => loadProjectRemappings(escapedProj)).toThrow(/outside projectRoot/)
		} finally {
			rmSync(escapedProj, { recursive: true, force: true })
		}
	})
})
