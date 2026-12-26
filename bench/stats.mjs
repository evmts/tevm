// Order statistics for benchmark samples. Dependency-free and deterministic.

/**
 * The `p` quantile (0..1) of an ascending array, by linear interpolation between ranks.
 * @param {readonly number[]} sorted Ascending samples.
 * @param {number} p Quantile in [0, 1].
 * @returns {number}
 */
export const quantile = (sorted, p) => {
	if (sorted.length === 0) throw new RangeError('quantile of an empty sample')
	const rank = (sorted.length - 1) * p
	const low = Math.floor(rank)
	const high = Math.ceil(rank)
	return sorted[low] + (sorted[high] - sorted[low]) * (rank - low)
}

/**
 * Summarize samples: count, min, median, p95, p99, max, and the interquartile range.
 * @param {readonly number[]} samples Nanoseconds per operation.
 * @returns {{n: number, min: number, median: number, p95: number, p99: number, max: number, iqr: number}}
 */
export const summarize = (samples) => {
	if (samples.some((value) => !Number.isFinite(value) || value < 0)) {
		throw new RangeError('Expected finite non-negative timings')
	}
	const sorted = [...samples].sort((a, b) => a - b)
	return {
		n: sorted.length,
		min: sorted[0],
		median: quantile(sorted, 0.5),
		p95: quantile(sorted, 0.95),
		p99: quantile(sorted, 0.99),
		max: sorted[sorted.length - 1],
		iqr: quantile(sorted, 0.75) - quantile(sorted, 0.25),
	}
}
