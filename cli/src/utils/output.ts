import { readFileSync } from 'node:fs'
import { decodeFunctionData, decodeFunctionResult } from 'viem'

/**
 * Serialize arbitrary JS values (including `bigint`, `Set`, `Map`, `Error`, and cyclic references)
 * to deterministic JSON without external JSON-BigInt dependencies.
 */
export function safeJsonStringify(value: unknown, space?: number): string {
	const ancestors: object[] = []
	return JSON.stringify(
		value,
		function (_key: string, current: unknown): unknown {
			if (typeof current === 'bigint') {
				return current.toString()
			}
			if (current instanceof Set) {
				return [...current]
			}
			if (current instanceof Map) {
				return Object.fromEntries(current)
			}
			if (current instanceof Error) {
				return {
					name: current.name,
					message: current.message,
				}
			}
			if (current !== null && typeof current === 'object') {
				while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
					ancestors.pop()
				}
				if (ancestors.includes(current)) {
					return '[Circular]'
				}
				ancestors.push(current)
			}
			return current
		},
		space,
	)
}

export type JsonSuccess = {
	ok: true
	command: string
	result: unknown
	session?: string
}

export type JsonFailure = {
	ok: false
	command: string
	error: {
		message: string
	}
	session?: string
}

type TraceFrame = {
	type?: string
	from?: string
	to?: string
	value?: bigint | string
	gas?: bigint | string
	gasUsed?: bigint | string
	input?: `0x${string}`
	output?: `0x${string}`
	error?: string
	revertReason?: string
	calls?: TraceFrame[]
}

/**
 * Serialize a successful CLI result with the stable TEVM CLI envelope.
 *
 * @example
 * ```ts
 * formatJsonSuccess('get-chain-id', 10n)
 * // {"ok":true,"command":"get-chain-id","result":"10"}
 * ```
 */
export function formatJsonSuccess(command: string, result: unknown, session?: string): string {
	const output: JsonSuccess = {
		ok: true,
		command,
		result,
		...(session ? { session } : {}),
	}
	return safeJsonStringify(output, 2)
}

/**
 * Serialize a failed CLI result with the stable TEVM CLI envelope.
 *
 * @example
 * ```ts
 * formatJsonFailure('call', new Error('execution reverted'))
 * ```
 */
export function formatJsonFailure(command: string, error: unknown, session?: string): string {
	const message = (() => {
		if (error instanceof Error) {
			return error.message
		}
		if (error && typeof error === 'object') {
			if ('message' in error && typeof error.message === 'string') {
				return error.message
			}
			if ('shortMessage' in error && typeof error.shortMessage === 'string') {
				return error.shortMessage
			}
			return safeJsonStringify(error)
		}
		return String(error)
	})()
	const output: JsonFailure = {
		ok: false,
		command,
		error: {
			message,
		},
		...(session ? { session } : {}),
	}
	return safeJsonStringify(output, 2)
}

function loadAbi(abiOption: unknown): readonly unknown[] | undefined {
	if (typeof abiOption !== 'string' || abiOption.length === 0) {
		return undefined
	}
	try {
		const source = abiOption.trim().startsWith('[') ? abiOption : readFileSync(abiOption, 'utf8')
		const parsed: unknown = JSON.parse(source)
		return Array.isArray(parsed) ? parsed : undefined
	} catch {
		return undefined
	}
}

function formatArgument(value: unknown): string {
	if (typeof value === 'bigint') {
		return value.toString()
	}
	if (typeof value === 'string') {
		return JSON.stringify(value)
	}
	return safeJsonStringify(value)
}

function decodeFrame(frame: TraceFrame, abi: readonly unknown[] | undefined): string | undefined {
	if (!abi || !frame.input || frame.input === '0x') {
		return undefined
	}
	try {
		const decoded = decodeFunctionData({ abi: abi as import('viem').Abi, data: frame.input })
		const call = `${decoded.functionName}(${(decoded.args ?? []).map(formatArgument).join(', ')})`
		if (!frame.output || frame.output === '0x' || frame.error) {
			return call
		}
		try {
			const output = decodeFunctionResult({
				abi: abi as import('viem').Abi,
				functionName: decoded.functionName,
				data: frame.output,
			})
			return `${call} => ${formatArgument(output)}`
		} catch {
			return call
		}
	} catch {
		return undefined
	}
}

function renderFrame(
	frame: TraceFrame,
	abi: readonly unknown[] | undefined,
	prefix: string,
	isLast: boolean,
	isRoot: boolean,
): string[] {
	const branch = isRoot ? '' : isLast ? '└─ ' : '├─ '
	const decoded = decodeFrame(frame, abi)
	const selector = frame.input?.slice(0, 10)
	const call =
		decoded ?? `${frame.type ?? 'CALL'} ${frame.to ?? '<create>'}${selector && selector !== '0x' ? ` ${selector}` : ''}`
	const gas = frame.gasUsed === undefined ? '' : ` [gas ${frame.gasUsed.toString()}]`
	const failure = frame.revertReason ? ` REVERT ${frame.revertReason}` : frame.error ? ` ERROR ${frame.error}` : ''
	const lines = [`${prefix}${branch}${call}${gas}${failure}`]
	const children = frame.calls ?? []
	const childPrefix = isRoot ? '' : `${prefix}${isLast ? '   ' : '│  '}`
	for (const [index, child] of children.entries()) {
		lines.push(...renderFrame(child, abi, childPrefix, index === children.length - 1, false))
	}
	return lines
}

/**
 * Render a call-tracer result as a compact tree with decoded calls, gas, and revert reasons.
 *
 * @example
 * ```ts
 * renderCallTrace({ type: 'CALL', to: '0xabc', input: '0x', gasUsed: 21000n })
 * // CALL 0xabc [gas 21000]
 * ```
 */
export function renderCallTrace(trace: TraceFrame, abiOption?: unknown): string {
	return renderFrame(trace, loadAbi(abiOption), '', true, true).join('\n')
}

/**
 * Format a result for human-readable terminal output.
 *
 * @example
 * ```ts
 * formatHumanResult('get-chain-id', 10n)
 * // 10
 * ```
 */
export function formatHumanResult(command: string, result: unknown, options: Record<string, unknown>): string {
	if (command === 'call' && typeof result === 'object' && result !== null) {
		if ('trace' in result && (result as { trace?: unknown }).trace) {
			return renderCallTrace((result as { trace: TraceFrame }).trace, options['abi'])
		}
		if ('type' in result && 'input' in result && ('gasUsed' in result || 'calls' in result)) {
			return renderCallTrace(result as TraceFrame, options['abi'])
		}
	}
	if (typeof result === 'string') {
		return result
	}
	if (typeof result === 'bigint') {
		return result.toString()
	}
	return safeJsonStringify(result, 2)
}
