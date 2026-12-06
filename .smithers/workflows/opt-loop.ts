import { Flow } from '@smthrs/flow'
import { CiJob } from '@smthrs/sandbox'

const optLoopJob = CiJob.make('tevm-opt-loop', {
	steps: [
		{
			name: 'doctor-and-procedural-workloads',
			run: 'bash scripts/agent-env.sh --doctor && node scripts/microarch-bench.mjs generate --seed 1337 --count 12 --out .smithers/reports/procedural-workloads.json',
		},
		{
			name: 'capture-v8-microarch-baseline',
			run: 'node scripts/microarch-bench.mjs run --iterations 15 --warmup 3 --check-invariants --json-out .smithers/reports/opt-loop-microarch.json',
		},
		{
			name: 'verify-observability-and-evals',
			run: 'node scripts/observability-lint.mjs && node --test scripts/devx-tools.test.mjs && node evals/validate-suite.mjs',
		},
	],
})

export default Flow.make('opt-loop', {
	description:
		'Repeatable hypothesis -> V8 IC/cache/branch profiling -> Mann-Whitney U statistical gate optimization loop for evmts/tevm.',
	capabilities: ['sandbox:job'],
	modelInvocable: true,
	payload: {},
	body: () => optLoopJob.call(),
})
