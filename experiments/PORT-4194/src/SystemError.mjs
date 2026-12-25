/** Failure with a stable `code`, so a test can tell a refused predeploy from a broken one. */
export class SystemError extends Error {
	constructor(code, message, options) {
		super(message, options)
		this.name = 'SystemError'
		this.code = code
	}
}
