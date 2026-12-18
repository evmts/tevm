import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
	buildByoaMcpGuide,
	MAX_TTL_SECONDS,
	mintOneTimeToken,
	readSecretFile,
	redactToken,
	SandboxAuthError,
	TOKEN_PREFIX,
	verifyAndConsumeOneTimeToken,
} from './sandbox-auth.mjs'

const secret = randomBytes(32).toString('hex')

test('mints, verifies, and rejects replay of a single-use smithers-sandbox token', () => {
	const replay = new Set()
	const now = 1_800_000_000_000
	const minted = mintOneTimeToken({
		secret,
		role: 'smithers-sandbox',
		subject: 'sandbox-worker-1',
		runId: 'ci:delivery-42',
		ttlSeconds: 120,
		nowMs: now,
	})
	assert.equal(minted.claims.trusted, true)
	assert.equal(minted.claims.cacheWrite, true)
	assert.equal(minted.claims.gateAttest, true)
	assert.notEqual(minted.redacted, minted.token)
	assert.ok(redactToken(minted.token).includes('...'))

	const verified = verifyAndConsumeOneTimeToken({
		token: minted.token,
		secret,
		replayStore: replay,
		requiredScope: 'cache:write',
		nowMs: now + 10_000,
	})
	assert.equal(verified.jti, minted.claims.jti)

	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: minted.token, secret, replayStore: replay, nowMs: now + 20_000 }),
		(err) => err instanceof SandboxAuthError && err.code === 'token_replayed',
	)
})

test('strictly blocks untrusted contributors from cache:write and gates:attest while allowing cache:read', () => {
	const replay = new Set()
	const minted = mintOneTimeToken({
		secret,
		role: 'untrusted-contributor',
		subject: 'external-pr-author',
		runId: 'pr:999',
	})
	assert.equal(minted.claims.trusted, false)
	assert.equal(minted.claims.cacheWrite, false)
	assert.equal(minted.claims.gateAttest, false)
	assert.deepEqual(minted.claims.scopes, ['cache:read', 'mcp:read', 'execution:untrusted'])

	assert.throws(
		() =>
			mintOneTimeToken({
				secret,
				role: 'untrusted-contributor',
				subject: 'external-pr-author',
				runId: 'pr:999',
				scopes: ['cache:read', 'cache:write'],
			}),
		(err) => err instanceof SandboxAuthError && err.code === 'untrusted_privilege_escalation',
	)

	assert.throws(
		() =>
			mintOneTimeToken({
				secret,
				role: 'untrusted-contributor',
				subject: 'external-pr-author',
				runId: 'pr:999',
				scopes: ['gates:attest'],
			}),
		(err) => err instanceof SandboxAuthError && err.code === 'untrusted_privilege_escalation',
	)

	const verified = verifyAndConsumeOneTimeToken({
		token: minted.token,
		secret,
		replayStore: replay,
		requiredScope: 'cache:read',
	})
	assert.equal(verified.role, 'untrusted-contributor')
})

test('rejects expired tokens and tampered signatures', () => {
	const replay = new Set()
	const now = 1_800_000_000_000
	const minted = mintOneTimeToken({
		secret,
		role: 'maintainer',
		subject: 'roninjin10',
		runId: 'release:1',
		ttlSeconds: 30,
		nowMs: now,
	})
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: minted.token, secret, replayStore: replay, nowMs: now + 31_000 }),
		(err) => err instanceof SandboxAuthError && err.code === 'token_expired',
	)
	const tampered = `${minted.token.slice(0, -2)}AA`
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: tampered, secret, replayStore: replay, nowMs: now + 5_000 }),
		(err) => err instanceof SandboxAuthError && err.code === 'invalid_signature',
	)
})

test('readSecretFile enforces 0600 permissions', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'tevm-auth-'))
	try {
		const path = join(dir, 'secret.txt')
		await writeFile(path, `${secret}\n`, { mode: 0o644 })
		await chmod(path, 0o644)
		await assert.rejects(
			() => readSecretFile(path),
			(err) => err instanceof SandboxAuthError && err.code === 'insecure_secret_file',
		)
		await chmod(path, 0o600)
		assert.equal(await readSecretFile(path), secret)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
})

test('buildByoaMcpGuide emits canonical smithers.sh/evmts/tevm/mcp endpoints', () => {
	const guide = buildByoaMcpGuide()
	assert.equal(guide.mcpUrl, 'https://smithers.sh/evmts/tevm/mcp')
	assert.equal(guide.objectStore, 'https://build.smithers.sh')
	assert.ok(guide.clients.claude.includes('https://smithers.sh/evmts/tevm/mcp'))
	assert.ok(guide.clients.codex.includes('https://smithers.sh/evmts/tevm/mcp'))
	assert.ok(guide.clients.antigravity.includes('https://smithers.sh/evmts/tevm/mcp'))
})

test('verifier rejects forged untrusted scopes, unknown roles, empty jti, oversized TTL, and weak secrets', () => {
	const signRaw = (claims) => {
		const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url')
		const sig = createHmac('sha256', secret).update(`tevm-sandbox-ot:v1:${encoded}`).digest('base64url')
		return `${TOKEN_PREFIX}${encoded}.${sig}`
	}
	const now = 1_800_000_000_000
	const iat = Math.floor(now / 1000)

	// Forged untrusted token carrying cache:write scope with trusted: false
	const forgedUntrusted = signRaw({
		v: 1,
		jti: 'jti-1',
		role: 'untrusted-contributor',
		scopes: ['cache:write'],
		trusted: false,
		cacheWrite: false,
		gateAttest: false,
		iat,
		exp: iat + 60,
	})
	assert.throws(
		() =>
			verifyAndConsumeOneTimeToken({
				token: forgedUntrusted,
				secret,
				replayStore: new Set(),
				requiredScope: 'cache:write',
				nowMs: now,
			}),
		(err) => err instanceof SandboxAuthError && err.code === 'untrusted_privilege_escalation',
	)

	// Unknown role
	const unknownRole = signRaw({ v: 1, jti: 'jti-2', role: 'root', scopes: ['cache:write'], iat, exp: iat + 60 })
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: unknownRole, secret, replayStore: new Set(), nowMs: now }),
		(err) => err instanceof SandboxAuthError && err.code === 'invalid_role',
	)

	// Empty jti
	const emptyJti = signRaw({ v: 1, jti: '', role: 'maintainer', scopes: ['cache:read'], iat, exp: iat + 60 })
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: emptyJti, secret, replayStore: new Set(), nowMs: now }),
		(err) => err instanceof SandboxAuthError && err.code === 'malformed_claims',
	)

	// Oversized TTL
	const oversizedTtl = signRaw({
		v: 1,
		jti: 'jti-3',
		role: 'maintainer',
		scopes: ['cache:read'],
		iat,
		exp: iat + MAX_TTL_SECONDS + 10,
	})
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: oversizedTtl, secret, replayStore: new Set(), nowMs: now }),
		(err) => err instanceof SandboxAuthError && err.code === 'invalid_ttl',
	)

	// Weak secret
	assert.throws(
		() => verifyAndConsumeOneTimeToken({ token: forgedUntrusted, secret: 'short', replayStore: new Set(), nowMs: now }),
		(err) => err instanceof SandboxAuthError && err.code === 'weak_secret',
	)

	// Map replayStore prunes expired entries
	const replayMap = new Map([['old-jti', iat - 10]])
	const minted = mintOneTimeToken({
		secret,
		role: 'maintainer',
		subject: 'roninjin10',
		runId: 'r:1',
		ttlSeconds: 60,
		nowMs: now,
	})
	verifyAndConsumeOneTimeToken({ token: minted.token, secret, replayStore: replayMap, nowMs: now + 1_000 })
	assert.equal(replayMap.has('old-jti'), false)
	assert.equal(replayMap.has(minted.claims.jti), true)
})

test('readSecretFile rejects directories and CLI accepts mcp-guide alias', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'tevm-auth-dir-'))
	try {
		await chmod(dir, 0o700)
		await assert.rejects(
			() => readSecretFile(dir),
			(err) => err instanceof SandboxAuthError && err.code === 'insecure_secret_file',
		)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}

	const scriptPath = resolve(fileURLToPath(new URL('./sandbox-auth.mjs', import.meta.url)))
	const out = execFileSync(process.execPath, [scriptPath, 'mcp-guide'], { encoding: 'utf8' })
	const parsed = JSON.parse(out)
	assert.equal(parsed.mcpUrl, 'https://smithers.sh/evmts/tevm/mcp')
})
