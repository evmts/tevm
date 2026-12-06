import { candidateDir, checkJson } from '../lib/check.mjs'
checkJson({
	workdir: candidateDir(),
	required: [/debug_traceCall/, /callTracer/, /error|revertReason/],
	validate: (v, a) => {
		a.equal(v.type, 'CALL')
		a.equal(v.reverted, true)
		a.ok(typeof v.error === 'string' && v.error.length > 0)
		a.ok(BigInt(v.gasUsed) > 0n)
	},
})
