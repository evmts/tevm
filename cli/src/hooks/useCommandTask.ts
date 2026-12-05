import { useEffect, useRef, useState } from 'react'

type Result<Value> = { data?: Value; error: Error | null }

function taskError(error: unknown): Error {
	if (error instanceof Error) return error
	const message = error && typeof error === 'object' && 'message' in error ? error.message : error
	return new Error(String(message))
}

/** Run a one-shot command task when its input key changes and ignore obsolete results. */
export function useCommandTask<Value>(key: string, run: () => Promise<Value>, enabled = true) {
	const runRef = useRef(run)
	runRef.current = run
	const current = useRef<{ key: string; promise: Promise<Value> } | undefined>(undefined)
	const [settled, setSettled] = useState<{ key: string; result: Result<Value> }>()
	useEffect(() => {
		if (!enabled) return
		let active = true
		const finish = (result: Result<Value>) => {
			if (active) setSettled({ key, result })
		}
		if (current.current?.key !== key) {
			current.current = { key, promise: Promise.resolve().then(runRef.current) }
		}
		void current.current.promise.then(
			(data) => finish({ data, error: null }),
			(error: unknown) => finish({ error: taskError(error) }),
		)
		return () => {
			active = false
		}
	}, [key, enabled])

	const result = enabled && settled?.key === key ? settled.result : undefined
	return { data: result?.data, error: result?.error ?? null, isLoading: enabled && !result }
}
