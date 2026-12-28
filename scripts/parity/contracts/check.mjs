import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { InvalidBytecodeError } from '../../../packages/errors/dist/index.js'
import { definePredeploy } from '../../../packages/predeploys/src/definePredeploy.js'

const root = join(import.meta.dirname, '../../..')
const workspace = join(root, 'packages/contract')
const version = '1.0.1'
const integrity = 'L97Tjx8/j4qT2hRByqrQJQQUpoaTwAxdECeiOTCtfirrLSpJRn4nPJG+2VTYmWqr5zgVz1G4PmgUuPgQKqYfSw=='
const temp = mkdtempSync(join(tmpdir(), 'tevm-contract-'))

async function run(directory, expectedError) {
	for (const name of ['consumer.mjs', 'inference.mts']) {
		copyFileSync(join(import.meta.dirname, name), join(directory, name))
	}
	execFileSync(
		'pnpm',
		[
			'exec',
			'tsc',
			'--ignoreConfig',
			'--strict',
			'--skipLibCheck',
			'--noEmit',
			'--module',
			'nodenext',
			'--target',
			'es2022',
			join(directory, 'inference.mts'),
		],
		{ cwd: root, stdio: 'inherit' },
	)
	const { exercise } = await import(pathToFileURL(join(directory, 'consumer.mjs')))
	return exercise(definePredeploy, expectedError)
}

try {
	const local = join(temp, 'local')
	mkdirSync(join(local, 'node_modules/@tevm'), { recursive: true })
	symlinkSync(workspace, join(local, 'node_modules/@tevm/contract'), 'dir')
	const baseline = await run(local, InvalidBytecodeError)

	const packed = join(temp, 'packed')
	mkdirSync(packed)
	const filename = execFileSync('npm', ['pack', '--silent', '--ignore-scripts', `@tevm/contract@${version}`], {
		cwd: packed,
		encoding: 'utf8',
	}).trim()
	const archive = join(packed, filename)
	assert.equal(createHash('sha512').update(readFileSync(archive)).digest('base64'), integrity)
	execFileSync(
		'npm',
		['install', '--prefix', packed, '--ignore-scripts', '--no-audit', '--no-fund', '--no-save', archive],
		{
			cwd: packed,
			stdio: 'inherit',
		},
	)
	const installed = join(packed, 'node_modules/@tevm/contract')
	assert.notEqual(realpathSync(installed), realpathSync(workspace))
	assert.equal(JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version, version)
	assert.deepEqual(await run(packed, Error), baseline)
	console.log(
		`Workspace and packed @tevm/contract@${version} passed consumer and inference checks. Missing bytecode differs as expected.`,
	)
} finally {
	rmSync(temp, { recursive: true, force: true })
}
