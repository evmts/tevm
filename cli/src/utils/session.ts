import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export type CliSession = {
	version: 2
	name: string
	forkUrl?: string
	forkBlock?: string
	blockNumber?: string
	updatedAt: string
	state?: `0x${string}`
}

type SessionClient = {
	getBlockNumber: () => Promise<bigint>
	tevmMine: (params: { blocks: number; interval: number }) => Promise<unknown>
}

const SESSION_NAME = /^[a-zA-Z0-9._-]+$/
const HEX_DATA_RE = /^0x[0-9a-fA-F]*$/
const LOCK_STALE_MS = 60_000
const LOCK_TIMEOUT_MS = 15_000
/** ZEVM rejects a mine request for more blocks than this. */
const MAX_MINE_BLOCKS = 10_000n

/**
 * Resolve the state file used for a named CLI session.
 *
 * @example
 * ```ts
 * getSessionPath('optimism')
 * // ~/.tevm/sessions/optimism.json
 * ```
 */
export function getSessionPath(name: string, sessionDirectory = process.env['TEVM_SESSION_DIR']): string {
	if (!name || name === '.' || name === '..' || !SESSION_NAME.test(name)) {
		throw new Error('Session names may contain only letters, numbers, dots, underscores, and hyphens')
	}
	const directory = sessionDirectory || path.join(homedir(), '.tevm', 'sessions')
	return path.join(directory, `${name}.json`)
}

/** Validate deserialized session metadata to fail cleanly on corrupted or tampered session files. */
function validateSessionPayload(raw: unknown, expectedName: string, sessionPath: string): CliSession {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		throw new Error(`Unsupported or invalid TEVM session file: ${sessionPath}`)
	}
	const candidate = raw as Record<string, unknown>
	if (candidate['version'] !== 2 || candidate['name'] !== expectedName || typeof candidate['updatedAt'] !== 'string') {
		throw new Error(`Unsupported or invalid TEVM session file: ${sessionPath}`)
	}
	if (candidate['forkUrl'] !== undefined && typeof candidate['forkUrl'] !== 'string') {
		throw new Error(`Invalid forkUrl in TEVM session file: ${sessionPath}`)
	}
	if (candidate['forkBlock'] !== undefined) {
		if (typeof candidate['forkBlock'] !== 'string') {
			throw new Error(`Invalid forkBlock in TEVM session file: ${sessionPath}`)
		}
		parseSessionBlockNumber(candidate['forkBlock'], 'forkBlock')
	}
	if (candidate['blockNumber'] !== undefined) {
		if (typeof candidate['blockNumber'] !== 'string') {
			throw new Error(`Invalid blockNumber in TEVM session file: ${sessionPath}`)
		}
		parseSessionBlockNumber(candidate['blockNumber'], 'blockNumber')
	}
	if (
		candidate['state'] !== undefined &&
		(typeof candidate['state'] !== 'string' || !HEX_DATA_RE.test(candidate['state']))
	) {
		throw new Error(`Invalid state hex in TEVM session file: ${sessionPath}`)
	}
	return candidate as CliSession
}

/**
 * Read a CLI session if it exists.
 *
 * @example
 * ```ts
 * const session = readSession('optimism')
 * ```
 */
export function readSession(name: string, sessionDirectory?: string): CliSession | undefined {
	const sessionPath = getSessionPath(name, sessionDirectory)
	if (!existsSync(sessionPath)) {
		return undefined
	}
	let parsed: unknown
	try {
		parsed = JSON.parse(readFileSync(sessionPath, 'utf8'))
	} catch (error) {
		throw new Error(
			`Corrupted TEVM session file ${sessionPath}: ${error instanceof Error ? error.message : String(error)}`,
		)
	}
	return validateSessionPayload(parsed, name, sessionPath)
}

/**
 * Atomically persist a CLI session.
 *
 * @example
 * ```ts
 * writeSession({ version: 2, name: 'local', updatedAt: new Date().toISOString() })
 * ```
 */
export function writeSession(session: CliSession, sessionDirectory?: string): string {
	const sessionPath = getSessionPath(session.name, sessionDirectory)
	mkdirSync(path.dirname(sessionPath), { recursive: true })
	const temporaryPath = `${sessionPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`
	try {
		writeFileSync(temporaryPath, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 })
		renameSync(temporaryPath, sessionPath)
	} catch (error) {
		try {
			unlinkSync(temporaryPath)
		} catch {
			// Best-effort cleanup of temp file
		}
		throw error
	}
	return sessionPath
}

function isProcessAlive(pid: number): boolean {
	try {
		process.kill(pid, 0)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM'
	}
}

function tryClearStaleLock(lockDir: string): boolean {
	const ownerFile = path.join(lockDir, 'owner.json')
	try {
		if (existsSync(ownerFile)) {
			const owner = JSON.parse(readFileSync(ownerFile, 'utf8')) as { pid?: number; acquiredAt?: number }
			const deadPid = typeof owner.pid === 'number' && !isProcessAlive(owner.pid)
			const expired = typeof owner.acquiredAt === 'number' && Date.now() - owner.acquiredAt > LOCK_STALE_MS
			if (deadPid || expired) {
				rmSync(lockDir, { recursive: true, force: true })
				return true
			}
			return false
		}
		const stats = statSync(lockDir, { throwIfNoEntry: false })
		if (stats && Date.now() - stats.mtimeMs > LOCK_STALE_MS) {
			rmSync(lockDir, { recursive: true, force: true })
			return true
		}
	} catch {
		// Another process may have already released or updated the lock
	}
	return false
}

/**
 * Execute an asynchronous operation while holding an advisory per-session lock directory.
 * Automatically recovers stale locks left behind by crashed or killed processes.
 */
export async function withSessionLock<T>(
	name: string,
	fn: () => Promise<T>,
	sessionDirectory?: string,
	timeoutMs = LOCK_TIMEOUT_MS,
): Promise<T> {
	const sessionPath = getSessionPath(name, sessionDirectory)
	mkdirSync(path.dirname(sessionPath), { recursive: true })
	const lockDir = `${sessionPath}.lock`
	const ownerFile = path.join(lockDir, 'owner.json')
	const deadline = Date.now() + timeoutMs

	while (true) {
		try {
			mkdirSync(lockDir)
			writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, acquiredAt: Date.now() }), { mode: 0o600 })
			break
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
				throw error
			}
			if (tryClearStaleLock(lockDir)) {
				continue
			}
			if (Date.now() >= deadline) {
				throw new Error(`Timed out waiting for lock on session "${name}" (${lockDir})`)
			}
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
	}

	try {
		return await fn()
	} finally {
		try {
			rmSync(lockDir, { recursive: true, force: true })
		} catch {
			// Ignore ENOENT / external removal
		}
	}
}

/**
 * Parse and validate a block number stored in session metadata.
 *
 * @example
 * ```ts
 * parseSessionBlockNumber('123', 'forkBlock')
 * // 123n
 * ```
 */
export function parseSessionBlockNumber(value: string, field: 'forkBlock' | 'blockNumber'): bigint {
	if (!/^(0|[1-9][0-9]*)$/.test(value)) {
		throw new Error(`Invalid ${field} "${value}"; expected a non-negative decimal block number`)
	}
	return BigInt(value)
}

/**
 * Restore the saved session height by mining empty blocks.
 *
 * Account and storage state is restored separately. Replaying empty blocks keeps
 * later commands at the same height even though transaction history is not saved.
 *
 * @example
 * ```ts
 * await restoreSessionBlockNumber(client, { version: 2, name: 'local', blockNumber: '3', updatedAt: '' })
 * ```
 */
export async function restoreSessionBlockNumber(client: SessionClient, session: CliSession): Promise<void> {
	if (!session.blockNumber) {
		return
	}
	const current = await client.getBlockNumber()
	const target = parseSessionBlockNumber(session.blockNumber, 'blockNumber')
	if (target < current) {
		throw new Error(`Session blockNumber ${target} is behind the restored base block ${current}`)
	}
	const difference = target - current
	if (difference > BigInt(Number.MAX_SAFE_INTEGER)) {
		throw new Error(`Session blockNumber difference ${difference} is too large to restore safely`)
	}
	for (let remaining = difference; remaining > 0n; remaining -= MAX_MINE_BLOCKS) {
		const blocks = remaining < MAX_MINE_BLOCKS ? remaining : MAX_MINE_BLOCKS
		await client.tevmMine({ blocks: Number(blocks), interval: 1 })
	}
}
