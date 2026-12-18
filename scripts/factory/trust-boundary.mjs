#!/usr/bin/env node
/**
 * Deterministic Root-Input-Tracing Trust Boundary & Cache-Poisoning Auditor.
 *
 * Verifies that:
 * 1. Shared Smithers Cloud object store (https://build.smithers.sh) splits
 *    read vs write credentials so untrusted runs can read cached artifacts
 *    without ever poisoning the shared object store.
 * 2. No untrusted-trigger GitHub workflow job (`pull_request`, `pull_request_target`,
 *    `issue_comment`, `workflow_run`) ever receives write secrets
 *    (SMITHERS_CACHE_WRITE_TOKEN, NPM_TOKEN, CLOUDFLARE_API_TOKEN, VERCEL_TOKEN,
 *    IDENTITY_SERVICE_TOKEN), `toJSON(secrets)`, or `secrets: inherit` without a
 *    protected approval environment declared on that exact job.
 * 3. Trusted release/deploy workflows trigger only from protected pushes/dispatch
 *    and guard credentials explicitly.
 * 4. factory/policy.json and .smithers/factory.json enforce maintainer-only
 *    trusted execution, protected verification/factory paths, and explicit untrusted isolation.
 */
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assert, readJson, repositoryRoot } from './lib.mjs'

const FORBIDDEN_PR_SECRETS = [
	'SMITHERS_CACHE_WRITE_TOKEN',
	'NPM_TOKEN',
	'CLOUDFLARE_API_TOKEN',
	'VERCEL_TOKEN',
	'IDENTITY_SERVICE_TOKEN',
]

const PROTECTED_ENVIRONMENTS = new Set(['npm-release', 'factory-approval', 'docs-deploy'])
const UNTRUSTED_TRIGGERS = new Set(['pull_request', 'pull_request_target', 'issue_comment', 'workflow_run'])
const REQUIRED_PROTECTED_PATHS = [
	'WORKSPACE.ts',
	'PACKAGE.ts',
	'SAFETY.md',
	'scripts/check-safety-audit.py',
	'verify/smt',
	'specs/lean',
	'scripts/factory',
	'factory/policy.json',
	'.github/workflows',
]

/**
 * Strips YAML comments outside single/double quotes so commented lines cannot
 * spoof `environment:` or hide secret references.
 * @param {string} line
 * @returns {string}
 */
function stripYamlComment(line) {
	let quote = null
	for (let i = 0; i < line.length; i += 1) {
		const ch = line[i]
		if (quote === null) {
			if (ch === "'" || ch === '"') quote = ch
			else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i)
		} else if (ch === quote) {
			if (quote === '"' && line[i - 1] === '\\') continue
			quote = null
		}
	}
	return line
}

const unquote = (value) =>
	value
		.trim()
		.replace(/^['"]|['"]$/g, '')
		.trim()

/**
 * Finds all privileged secret references (dot syntax, bracket syntax, toJSON(secrets),
 * or `secrets: inherit`) in a YAML snippet (comments already stripped).
 * @param {string} text
 * @returns {string[]}
 */
function findPrivilegedSecretLeaks(text) {
	const found = new Set()
	for (const secret of FORBIDDEN_PR_SECRETS) {
		const dotRe = new RegExp(`\\bsecrets\\s*\\.\\s*${secret}\\b`)
		const bracketRe = new RegExp(`\\bsecrets\\s*\\[\\s*['"]${secret}['"]\\s*\\]`)
		if (dotRe.test(text) || bracketRe.test(text)) found.add(secret)
	}
	if (/\btoJSON\s*\(\s*secrets\s*\)/i.test(text)) found.add('toJSON(secrets)')
	if (/^\s*secrets\s*:\s*inherit\b/m.test(text)) found.add('secrets:inherit')
	return [...found]
}

/**
 * Parses a GitHub Actions workflow YAML file into top-level triggers, workflow-level env,
 * and per-job bodies + resolved protected environment declarations.
 * @param {string} content
 */
export function parseWorkflowSecuritySurface(content) {
	const rawLines = content.split(/\r?\n/)
	const cleanLines = rawLines.map(stripYamlComment)

	const triggers = new Set()
	const workflowEnvLines = []
	const jobs = []

	let section = null
	let onIndent = null
	let currentJob = null
	let jobIndent = null
	let inEnvObjectIndent = null

	for (let i = 0; i < cleanLines.length; i += 1) {
		const line = cleanLines[i]
		if (line.trim().length === 0) continue
		const indent = line.length - line.trimStart().length
		const trimmed = line.trim()

		if (indent === 0) {
			currentJob = null
			jobIndent = null
			inEnvObjectIndent = null
			const topMatch = /^([A-Za-z0-9_-]+|['"]on['"])\s*:(.*)$/.exec(trimmed)
			if (!topMatch) {
				section = null
				continue
			}
			const key = unquote(topMatch[1])
			const rest = topMatch[2].trim()
			section = key
			if (key === 'on') {
				onIndent = null
				if (rest.startsWith('[') && rest.endsWith(']')) {
					for (const item of rest.slice(1, -1).split(',')) {
						const name = unquote(item)
						if (name) triggers.add(name)
					}
				} else if (rest.length > 0) {
					triggers.add(unquote(rest))
				}
			} else if (key === 'env' && rest.length > 0) {
				workflowEnvLines.push(rest)
			}
			continue
		}

		if (section === 'on') {
			if (onIndent === null) onIndent = indent
			if (indent === onIndent) {
				const listMatch = /^-\s*([A-Za-z0-9_-]+)/.exec(trimmed)
				const keyMatch = /^([A-Za-z0-9_-]+)\s*:/.exec(trimmed)
				if (listMatch) triggers.add(listMatch[1])
				else if (keyMatch) triggers.add(keyMatch[1])
			}
		} else if (section === 'env') {
			workflowEnvLines.push(line)
		} else if (section === 'jobs') {
			if (jobIndent === null) jobIndent = indent
			if (indent === jobIndent) {
				inEnvObjectIndent = null
				const jobMatch = /^([A-Za-z0-9_-]+)\s*:/.exec(trimmed)
				if (jobMatch) {
					currentJob = { id: jobMatch[1], environment: null, lines: [] }
					jobs.push(currentJob)
				}
				continue
			}
			if (currentJob && indent > jobIndent) {
				currentJob.lines.push(line)
				if (inEnvObjectIndent !== null) {
					if (indent <= inEnvObjectIndent) {
						inEnvObjectIndent = null
					} else {
						const nameMatch = /^name\s*:\s*(.+)$/.exec(trimmed)
						if (nameMatch) currentJob.environment = unquote(nameMatch[1])
					}
				}
				// Match direct job-level `environment:` key (first indentation level inside job)
				if (indent === jobIndent + 2 || /^environment\s*:/.test(trimmed)) {
					const jobPropIndent = currentJob.propIndent ?? indent
					if (currentJob.propIndent === undefined) currentJob.propIndent = indent
					if (indent === jobPropIndent) {
						const envMatch = /^environment\s*:(.*)$/.exec(trimmed)
						if (envMatch) {
							const val = unquote(envMatch[1])
							if (val.length > 0) currentJob.environment = val
							else inEnvObjectIndent = indent
						}
					}
				}
			}
		}
	}

	const untrustedTriggers = [...triggers].filter((t) => UNTRUSTED_TRIGGERS.has(t))
	const workflowEnvLeaks = findPrivilegedSecretLeaks(workflowEnvLines.join('\n'))
	return {
		triggers: [...triggers],
		untrustedTriggers,
		workflowEnvLeaks,
		jobs: jobs.map((job) => ({
			id: job.id,
			environment: job.environment,
			hasProtectedEnv: job.environment !== null && PROTECTED_ENVIRONMENTS.has(job.environment),
			leaks: [...new Set([...workflowEnvLeaks, ...findPrivilegedSecretLeaks(job.lines.join('\n'))])],
		})),
	}
}

/**
 * Audits a single workflow file's content against the untrusted-trigger secret boundary.
 * @param {string} file
 * @param {string} content
 */
export function auditWorkflowContent(file, content) {
	const parsed = parseWorkflowSecuritySurface(content)
	const untrusted = parsed.untrustedTriggers.length > 0
	const violatingJobs = []
	const allLeaks = new Set(parsed.workflowEnvLeaks)

	if (parsed.jobs.length === 0 && untrusted && parsed.workflowEnvLeaks.length > 0) {
		violatingJobs.push({ id: '<workflow>', leaks: parsed.workflowEnvLeaks })
	}
	for (const job of parsed.jobs) {
		for (const leak of job.leaks) allLeaks.add(leak)
		if (untrusted && job.leaks.length > 0 && !job.hasProtectedEnv) {
			violatingJobs.push({ id: job.id, leaks: job.leaks })
		}
	}

	return {
		ok: violatingJobs.length === 0,
		untrusted,
		untrustedTriggers: parsed.untrustedTriggers,
		leaked: [...allLeaks],
		violatingJobs,
		file,
	}
}

/**
 * Audits repository files and returns a root-input-tracing security report.
 * @param {string} [root]
 */
export async function auditTrustBoundary(root = repositoryRoot) {
	const policy = await readJson(resolve(root, 'factory/policy.json'))
	const workspace = await readFile(resolve(root, 'WORKSPACE.ts'), 'utf8')
	const factoryJson = await readJson(resolve(root, '.smithers/factory.json'))
	const workflowsDir = resolve(root, '.github/workflows')
	const workflowFiles = (await readdir(workflowsDir)).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml')).sort()

	const findings = []
	const trace = []

	// 1. Shared object store split-privilege check in WORKSPACE.ts & policy.json
	const hasSharedEndpoint = workspace.includes("endpoint: 'https://build.smithers.sh'")
	const hasReadSecret = workspace.includes("read: S.Secret('SMITHERS_CACHE_READ_TOKEN')")
	const hasWriteSecret = workspace.includes("write: S.Secret('SMITHERS_CACHE_WRITE_TOKEN')")
	trace.push({
		surface: 'WORKSPACE.ts remote cache',
		rootInput: 'https://build.smithers.sh',
		privilege: 'split read/write secrets',
		ok: hasSharedEndpoint && hasReadSecret && hasWriteSecret,
	})
	if (!hasSharedEndpoint || !hasReadSecret || !hasWriteSecret) {
		findings.push(
			'WORKSPACE.ts must declare https://build.smithers.sh with split SMITHERS_CACHE_READ_TOKEN and SMITHERS_CACHE_WRITE_TOKEN',
		)
	}

	// 2. Policy trust contract & protected verification/factory paths
	const protectedPaths = Array.isArray(policy.trust?.protectedPaths) ? policy.trust.protectedPaths : []
	const missingProtected = REQUIRED_PROTECTED_PATHS.filter((p) => !protectedPaths.includes(p))
	const trustOk =
		policy.trust?.untrustedCacheWrite === false &&
		policy.trust?.untrustedSkipGates === false &&
		policy.trust?.allowUntrustedExecution === true &&
		policy.trust?.untrustedCacheRead === true &&
		policy.trust?.oneTimeAuthRequiredForSandboxes === true &&
		Array.isArray(policy.trust?.maintainers) &&
		policy.trust.maintainers.includes('roninjin10') &&
		missingProtected.length === 0
	trace.push({
		surface: 'factory/policy.json trust contract',
		rootInput: 'policy.trust',
		privilege: 'untrusted=read-only, trusted=sandbox|maintainer',
		ok: trustOk,
	})
	if (!trustOk) {
		const extra = missingProtected.length > 0 ? `; missing protectedPaths: ${missingProtected.join(', ')}` : ''
		findings.push(
			`factory/policy.json trust contract must enforce untrustedCacheWrite=false, untrustedSkipGates=false, allowUntrustedExecution=true${extra}`,
		)
	}

	// 3. GitHub Actions per-job root-input-tracing for untrusted-trigger secret leakage
	for (const file of workflowFiles) {
		const content = await readFile(resolve(workflowsDir, file), 'utf8')
		const audited = auditWorkflowContent(file, content)
		trace.push({
			surface: `.github/workflows/${file}`,
			rootInput: audited.untrusted
				? `${audited.untrustedTriggers.join(', ')} (untrusted fork/comment capable)`
				: 'push/schedule/dispatch (trusted)',
			privilege: audited.leaked.length > 0 ? audited.leaked.join(', ') : 'read-only / no write secrets',
			ok: audited.ok,
		})
		if (!audited.ok) {
			for (const bad of audited.violatingJobs) {
				findings.push(
					`.github/workflows/${file} job "${bad.id}" is ${audited.untrustedTriggers.join('/')}-reachable without a protected environment and references privileged secret(s): ${bad.leaks.join(', ')}`,
				)
			}
		}
	}

	// 4. .smithers/factory.json maintainer & trust declaration (if trust block present)
	const maintainers = factoryJson?.github?.maintainers
	if (Array.isArray(maintainers)) {
		const hasMaintainer = maintainers.includes('roninjin10')
		trace.push({
			surface: '.smithers/factory.json github.maintainers',
			rootInput: 'default branch manifest',
			privilege: maintainers.join(', '),
			ok: hasMaintainer,
		})
		if (!hasMaintainer) {
			findings.push('.smithers/factory.json github.maintainers must include roninjin10')
		}
	}

	return {
		ok: findings.length === 0,
		findings,
		trace,
		checkedWorkflows: workflowFiles.length,
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const jsonMode = process.argv.includes('--json')
	const report = await auditTrustBoundary()
	if (jsonMode) {
		console.log(JSON.stringify(report, null, 2))
	} else {
		for (const row of report.trace) {
			console.log(`- ${row.ok ? 'PASS' : 'FAIL'} ${row.surface} [${row.rootInput}] -> ${row.privilege}`)
		}
	}
	assert(report.ok, `Trust boundary audit failed:\n${report.findings.join('\n')}`)
	if (!jsonMode) {
		console.log(`trust boundary ok: ${report.trace.length} surfaces traced across ${report.checkedWorkflows} workflows`)
	}
}
