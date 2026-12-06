import { candidateDir, checkJson } from '../lib/check.mjs'
checkJson({
	workdir: candidateDir(),
	required: [/request\(/, /code/, /message/],
	validate: (v, a) => {
		a.equal(typeof v.code, 'number')
		a.ok(v.code < 0)
		a.equal(typeof v.message, 'string')
		a.ok(v.message.length > 0)
		a.equal(v.serializable, true)
	},
})
