import { createStore } from '../state/createStore.js'
import { safeJsonStringify } from '../utils/output.js'

export type LogEntry = {
	id: number
	timestamp: string
	type: 'request' | 'response' | 'error'
	content: string
}

export interface LogStore {
	logs: LogEntry[]
	nextId: number
	addLog: (type: 'request' | 'response' | 'error', content: unknown) => void
	clearLogs: () => void
}

function formatLogContent(content: unknown): string {
	if (typeof content === 'string') {
		return content
	}
	if (content instanceof Error) {
		return safeJsonStringify(
			{
				name: content.name,
				message: content.message,
				...('code' in content ? { code: (content as { code?: unknown }).code } : {}),
				...(content.stack ? { stack: content.stack } : {}),
			},
			2,
		)
	}
	try {
		return safeJsonStringify(content, 2)
	} catch {
		return String(content)
	}
}

export const useLogStore = createStore<LogStore>((set) => ({
	logs: [],
	nextId: 1,
	addLog: (type, content) =>
		set((state) => ({
			logs: [
				...state.logs.slice(-100),
				{
					id: state.nextId,
					timestamp: new Date().toLocaleTimeString(),
					type,
					content: formatLogContent(content),
				},
			],
			nextId: state.nextId + 1,
		})),
	clearLogs: () => set({ logs: [] }),
}))

/**
 * Create a proxy around the request function that logs to the CLI log store.
 */
export function createLoggingRequestProxy<T extends (...args: never[]) => Promise<unknown>>(
	originalRequest: T,
	verbose: boolean,
): T {
	const { addLog } = useLogStore.getState()

	const proxiedRequest = async (...args: unknown[]) => {
		if (verbose) {
			addLog('request', args)
		}

		try {
			const result = await (originalRequest as unknown as (...params: unknown[]) => Promise<unknown>)(...args)
			if (verbose) {
				addLog('response', result)
			}
			return result
		} catch (error) {
			if (verbose) {
				addLog('error', error)
			}
			throw error
		}
	}

	return proxiedRequest as unknown as T
}
