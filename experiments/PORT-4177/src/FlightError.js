/**
 * A flight that did not commit, or whose outcome is unknown.
 * `rolledBack: true` means that no step of the flight remains in the server's state.
 * `rolledBack: undefined` means that the outcome is unknown.
 */
export class FlightError extends Error {
	name = 'FlightError'
	/**
	 * @param {string} message
	 * @param {{ step?: number; method?: string; code?: number; data?: unknown; rolledBack?: boolean; lost?: string; cause?: unknown }} details
	 */
	constructor(message, { cause, ...details }) {
		super(message, cause === undefined ? undefined : { cause })
		this.step = details.step
		this.method = details.method
		this.code = details.code
		this.data = details.data
		this.rolledBack = details.rolledBack
		this.lost = details.lost
	}
}
