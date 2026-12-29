import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// One approved maintenance release. Never infer a version or artifact from a
// workflow input, a moving tag, a workspace manifest or a draft release name.
const repo = 'evmts/tevm'
const version = '1.0.0-next.150'
const tag = 'compat-1x'
const registry = 'https://registry.npmjs.org'
const archives = [
	{
		name: '@tevm/common',
		file: 'tevm-common-1.0.0-next.150.tgz',
		previous: '1.0.0-next.148',
		integrity: 'sha512-zQJq+nqYPZLVLXZPkxHvtBcgDn/65C3uR7iTYyzBppbKlEk/Qv+n4FU600QIq50AJF9L5AQWFDhaYhjKvYqzXQ==',
	},
	{
		name: 'tevm',
		file: 'tevm-1.0.0-next.150.tgz',
		previous: '1.0.0-next.149',
		integrity: 'sha512-+M7CdYiwRC1AvZ7UH0UidEiZCal0np87IyZbDKti7Ll8+M07jAZucWwe8jhfdx6cdRsrbb8qfgCzycl3WDEzng==',
	},
]
const integrity = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`

export function checkDispatch(env, hold, head) {
	assert.equal(env.GITHUB_REPOSITORY, repo)
	assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
	assert.equal(env.GITHUB_REF, 'refs/heads/main')
	assert.equal(env.GITHUB_WORKFLOW_REF, `${repo}/.github/workflows/release.yml@refs/heads/main`)
	assert.ok(env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
	assert.ok(!env.NPM_TOKEN && !env.NODE_AUTH_TOKEN)
	assert.equal(env.GITHUB_SHA, head, 'Stale dispatch. Review the new main before starting a new run.')
	assert.equal(
		hold,
		'Workspace npm publication is on hold pending fuzz, conformance and release review.\n' +
			'Only the two reviewed 1.0.0-next.150 archives in scripts/factory/publish-npm-1x.mjs are authorized via npm-release.\n',
		'Missing or changed 1.x release authorization',
	)
}

async function get(path) {
	const response = await fetch(`${registry}/${path}`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
	assert.ok(response.ok, `${path}: HTTP ${response.status}`)
	return response
}

export function registryPath(name) {
	if (name === 'viem') return 'viem/latest'
	if (name === '@tevm/common') return '@tevm%2fcommon'
	assert.equal(name, 'tevm')
	return 'tevm'
}

function validate(pkg, catalog, promoted = false) {
	assert.equal(catalog.name, pkg.name)
	const tags = catalog['dist-tags']
	assert.equal(tags.latest, promoted && pkg.name === 'tevm' ? version : pkg.previous)
	const published = catalog.versions[version]
	if (!published) {
		assert.equal(tags[tag], undefined)
		return false
	}
	assert.equal(published.dist.integrity, pkg.integrity, pkg.name)
	assert.equal(tags[tag], version)
	return true
}

// Validate both packages before the first write. On retry only skip a package
// if the registry already contains the reviewed bytes under the staging tag.
export async function publish({ catalog, npm, wait = sleep }) {
	const read = async (pkg, promoted) => validate(pkg, await catalog(pkg.name), promoted)
	async function confirm(pkg, promoted = false) {
		for (let i = 0; i < 12; i++) {
			const current = await catalog(pkg.name)
			if (current.versions[version] && (!promoted || current['dist-tags'].latest === version)) {
				assert.ok(validate(pkg, current, promoted))
				return
			}
			await wait(5000)
		}
		throw new Error(`Could not confirm ${pkg.name} on npm`)
	}
	const [common, facade] = archives
	await Promise.all(archives.map((pkg) => read(pkg)))
	for (const pkg of archives) {
		if (!(await read(pkg))) {
			npm('publish', pkg.file, '--ignore-scripts', '--access', 'public', '--provenance', '--tag', tag)
		}
		await confirm(pkg)
	}
	assert.ok(await read(common))
	assert.ok(await read(facade))
	npm('dist-tag', 'add', `tevm@${version}`, 'latest')
	await confirm(facade, true)
	assert.ok(await read(common))
}

async function main(dir) {
	const { env } = process
	const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim()
	const head = gh('api', `repos/${repo}/git/ref/heads/main`, '--jq', '.object.sha')
	checkDispatch(env, readFileSync('.changeset/.publish-hold', 'utf8'), head)
	assert.equal(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)).inputs.npm_1x, 'true')
	const catalog = async (name) => (await get(registryPath(name))).json()
	assert.equal((await catalog('viem')).version, '2.58.16', 'Retest with the new viem before publishing')
	for (const { file, integrity: expected } of archives) {
		gh('release', 'download', `npm-compat-${version}`, '--repo', repo, '--dir', dir, '--pattern', file)
		assert.equal(integrity(readFileSync(join(dir, file))), expected, file)
	}
	// Pin a CLI that supports OIDC dist-tag operations, without installing
	// dependencies or running install scripts on the trusted runner.
	const cli = Buffer.from(await (await get('npm/-/npm-12.2.3.tgz')).arrayBuffer())
	assert.equal(
		integrity(cli),
		'sha512-ovmNRRe76Jvcp1E6iOePQ6H9Zr4XMOrqgfaeGNhtRvP3XSl2Lo/a9C1N5/jRlLLrsqCem/omgGdZHpZ5a6yn1Q==',
	)
	delete env.GH_TOKEN
	execFileSync('tar', ['xzf', '-'], { cwd: dir, input: cli })
	const npm = (...args) =>
		execFileSync(process.execPath, ['package/bin/npm-cli.js', ...args], {
			cwd: dir,
			stdio: 'inherit',
			env: { ...env, NPM_CONFIG_USERCONFIG: '/dev/null', NPM_CONFIG_REGISTRY: registry },
		})
	await publish({ catalog, npm })
}

if (import.meta.main) {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-publish-'))
	try {
		await main(dir)
	} finally {
		rmSync(dir, { force: true, recursive: true })
	}
}
