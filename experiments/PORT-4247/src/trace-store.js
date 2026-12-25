const WINDOW = 7

/** Holds one full trace and answers for a single step, so the page never receives the whole trace. */
export const createTraceStore = (response) => {
	if (response?.error) return { error: response.error.message }
	const { structLogs = [], failed, returnValue, truncated, gas } = response?.result ?? {}
	return {
		meta: { steps: structLogs.length, failed, returnValue, truncated: Boolean(truncated), gas },
		frame(requested) {
			if (structLogs.length === 0) return undefined
			const step = Math.min(structLogs.length - 1, Math.max(0, Math.trunc(requested) || 0))
			const current = structLogs[step]
			const first = Math.max(0, Math.min(step - WINDOW, structLogs.length - 2 * WINDOW - 1))
			return {
				step,
				rows: structLogs
					.slice(first, first + 2 * WINDOW + 1)
					.map(({ pc, op, gas, gasCost, depth }, offset) => ({ step: first + offset, pc, op, gas, gasCost, depth })),
				stack: [...(current.stack ?? [])].reverse(),
				memory: current.memory ?? [],
				storage: Object.entries(current.storage ?? {}),
			}
		},
	}
}
