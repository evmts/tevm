/**
 * Run work in an exclusive backend snapshot and require confirmed cleanup.
 * @template T
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withSnapshot(client, run) {
	const id = await client.request({ method: 'evm_snapshot' })
	if (typeof id !== 'number' && (typeof id !== 'string' || !id)) throw new Error('evm_snapshot returned no snapshot ID')
	const outcome = await Promise.resolve()
		.then(run)
		.then(
			(value) => ({ value }),
			(error) => ({ error }),
		)
	try {
		const reverted = await client.request({ method: 'evm_revert', params: [id] })
		if (reverted !== true) throw new Error(`evm_revert returned ${JSON.stringify(reverted)}`)
	} catch (cause) {
		const message = `Failed to revert snapshot ${id}`
		throw 'error' in outcome ? new AggregateError([outcome.error, cause], message) : new Error(message, { cause })
	}
	if ('error' in outcome) throw outcome.error
	return outcome.value
}
