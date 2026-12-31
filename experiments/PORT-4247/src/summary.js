const LIMIT = 300
const clip = (value) => {
	const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? 'null')
	return text.length > LIMIT ? `${text.slice(0, LIMIT)}… (${text.length.toLocaleString('en-US')} characters)` : text
}

/** Small, cloneable form of a run. Raw responses can be tens of megabytes. */
export const summarize = ({ rpc, ...run }) => ({
	...run,
	rpc: rpc.map(({ request, response, ms, execution }) => ({
		method: request.method,
		params: clip(request.params ?? []),
		result: clip(response?.error ? response.error.message : (response?.result ?? null)),
		failed: Boolean(response?.error),
		execution,
		ms,
	})),
})
