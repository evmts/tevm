import { candidateDir, checkJson } from '../lib/check.mjs'
checkJson({
	workdir: candidateDir(),
	required: [/debug_traceCall/, /structLogs/, /gasCost/],
	validate: (v, a) => {
		a.equal(typeof v.topOpcode, 'string')
		a.ok(v.topOpcode.length > 0)
		a.ok(Number.isInteger(v.topGas) && v.topGas > 0)
		a.ok(Number.isInteger(v.totalSteps) && v.totalSteps > 1)
	},
})
