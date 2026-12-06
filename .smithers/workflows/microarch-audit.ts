import { Flow } from '@smthrs/flow'
import { CiJob } from '@smthrs/sandbox'

const microarchJob = CiJob.make('tevm-microarch-audit', {
	steps: [
		{
			name: 'doctor-and-observability-lint',
			run: 'bash scripts/agent-env.sh --doctor && node scripts/observability-lint.mjs',
		},
		{
			name: 'devx-unit-tests',
			run: 'node --test scripts/devx-tools.test.mjs',
		},
		{
			name: 'v8-ic-and-cache-regression-suite',
			run: [
				'node scripts/microarch-bench.mjs run --iterations 15 --warmup 3 --check-invariants --json-out .smithers/reports/microarch-latest.json',
				'arch=$(uname -m); os=$(uname -s | tr "[:upper:]" "[:lower:]")',
				'base="benchmarks/microarch-baselines/${arch}-${os}.json"',
				'if [ -f "$base" ]; then node scripts/microarch-bench.mjs compare "$base" .smithers/reports/microarch-latest.json --max-regression-pct 12; fi',
			].join('\n'),
		},
	],
})

export default Flow.make('microarch-audit', {
	description:
		'Run V8 inline-cache, L1/L2/L3 cache-pressure, and branch-prediction regression probes plus observability lint and eval suite validation.',
	capabilities: ['sandbox:job'],
	modelInvocable: true,
	payload: {},
	body: () => microarchJob.call(),
})
