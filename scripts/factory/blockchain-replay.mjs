import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Mini's branch-state fix landed after its Zig 0.17 migration. Remove this
// adapter once ZEVM can use a Mini pin containing ccb8e82048f7f826a7662f951962ddba31b8b6a5.
const pin = '695bd57af9fae624dbdb50965490364071cc9010'
const fixtures = 'c67e485ff8b5be9abc8ad15345ec21aa22e290d9'
const patch = fileURLToPath(new URL('./mini-branch-state.patch', import.meta.url))
/** @type {[string, string][]} */
const runnerFiles = [
	['header_validator.zig', 'daee19464dcfd6e84c578d4853edd7d87252ab64f4352eb4dea9080b8613ee37'],
	['runner.zig', '9f8de06ee20a9afb45a5aa05108ffe238fc70f17a0f1c4c33f557c38abf6540d'],
]

/** @param {string | Buffer} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * Check the exact passing test names from the upstream replay, independent
 * of parallel result order. Never accept a filtered or empty green run.
 * @param {string} output
 */
export function checkBlockchainReport(output) {
	const summary = output.split('\n').find((line) => line.startsWith('{"success":'))
	if (!summary) throw new Error('Missing Mini blockchain report')
	/** @type {{success:boolean, failed:number, todo:number, total:number, passed:number, skipped:number, tests:{status:string,name:string}[]}} */
	const report = JSON.parse(summary)
	const passed = report.tests.filter((row) => row.status === 'passed').map((row) => row.name)
	const skipped = report.tests.filter((row) => row.status === 'skipped').map((row) => row.name)
	if (
		report.success !== true ||
		report.failed !== 0 ||
		report.todo !== 0 ||
		report.total !== 1488 ||
		report.tests.length !== report.total ||
		report.passed !== 1404 ||
		report.skipped !== 84 ||
		passed.length !== report.passed ||
		skipped.length !== report.skipped ||
		sha256(skipped.sort().join('\n')) !== '379beddc3665163136e0e343a574d94d49fe8ad8ef9eabc904ec8690f05e9bc1' ||
		sha256(passed.sort().join('\n')) !== 'e87dc0d1d844dea9c8d83a27b4abf95908656dd6eea2ddd5102883df82126612'
	) {
		throw new Error('Expected all 1404 active Mini blockchain tests from the pinned 1488-case corpus')
	}
}

/**
 * Export only committed inputs. A dirty sibling, local build artifacts and
 * generated fixtures in the checkout must never change this release test.
 * @param {string} repo
 * @param {string} revision
 * @param {string} dest
 * @param {string[]} paths
 */
function exportTree(repo, revision, dest, paths) {
	mkdirSync(dest, { recursive: true })
	const archive = join(dest, 'inputs.tar')
	execFileSync('git', ['--no-replace-objects', 'archive', '--format=tar', '-o', archive, revision, '--', ...paths], {
		cwd: repo,
	})
	execFileSync('tar', ['-xf', archive, '-C', dest])
	rmSync(archive)
}

/**
 * Run the upstream fixture reader against the pinned VM in a private copy.
 * Neither the native checkout nor any fixture or runtime code is patched.
 * @param {string} mini
 */
export function runBlockchainReplay(mini) {
	const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: mini, encoding: 'utf8' }).trim()
	if (revision !== pin) throw new Error(`Update the Mini blockchain replay for revision ${revision}`)
	const cwd = mkdtempSync(join(tmpdir(), 'tevm-blockchain-'))
	try {
		exportTree(mini, pin, cwd, ['build.zig', 'build.zig.zon', 'src', 'test', 'test_runner.zig', 'examples', 'scripts'])
		// This pin discovers its legacy corpus in ethereum-tests/BlockchainTests.
		exportTree(join(mini, 'ethereum-tests'), fixtures, join(cwd, 'ethereum-tests'), ['BlockchainTests'])
		execFileSync('git', ['apply', '--unidiff-zero', patch], { cwd })
		for (const [name, digest] of runnerFiles) {
			if (sha256(readFileSync(join(cwd, 'test/specs', name))) !== digest) {
				throw new Error(`Unexpected Mini fixture reader in ${name}`)
			}
		}
		const output = execFileSync('zig', ['build', 'specs-blockchain'], {
			cwd,
			env: { ...process.env, TEST_FORMAT: 'json' },
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'inherit'],
			maxBuffer: 32 * 1024 * 1024,
		})
		process.stdout.write(output)
		checkBlockchainReport(output)
	} finally {
		rmSync(cwd, { recursive: true, force: true })
	}
}
