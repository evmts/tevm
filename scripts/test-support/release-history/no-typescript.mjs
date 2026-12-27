// Only for dependency-free release guards. Any accidental compiler use fails closed.
import { registerHooks } from 'node:module'

registerHooks({
	resolve(specifier, context, next) {
		if (specifier === 'typescript')
			return {
				shortCircuit: true,
				url: 'data:text/javascript,export default new Proxy({}, {get(_, key) {throw new Error("TypeScript unavailable in release-history fixture: " + String(key))}})',
			}
		return next(specifier, context)
	},
})
