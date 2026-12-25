import { execute } from './execute.js'
import { summarize } from './summary.js'
import { createTraceStore } from './trace-store.js'

/** One worker runs one sample, then is discarded or kept to answer trace steps. */
let module
let trace

self.onmessage = async ({ data }) => {
	if (data.type === 'boot') {
		module = data.module
		self.postMessage({ type: 'ready' })
	} else if (data.type === 'run') {
		const run = await execute(data.code, {
			module,
			traceAt: data.traceAt,
			onTrace: (response) => {
				trace = createTraceStore(response)
			},
		})
		self.postMessage({ type: 'result', run: summarize(run), trace: trace && { error: trace.error, ...trace.meta } })
	} else if (data.type === 'seek') {
		self.postMessage({ type: 'frame', frame: trace?.frame?.(data.step) })
	}
}
