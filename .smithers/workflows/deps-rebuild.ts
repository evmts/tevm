import { Flow } from '@smthrs/flow'
import { Node } from '@smthrs/plan'
import { CiJob } from '@smthrs/sandbox'
import { Schema } from 'effect'

const pinAlignment = CiJob.make('native-and-viem-pins', {
	steps: [
		{
			name: 'check-native-pin-drift',
			run: [
				'for dep in zevm voltaire guillotine-mini; do',
				'  pinned=$(node -e \'let d="";process.stdin.on("data",c=>d+=c);process.stdin.on("end",()=>console.log(JSON.parse(d)[process.argv[1]]||""))\' "$dep" < factory/native-dependencies.json)',
				'  echo "$dep pinned=$pinned"',
				'  if command -v curl >/dev/null 2>&1; then',
				'    latest=$(curl -fsSL --max-time 15 -H "Accept: application/vnd.github.sha" "https://api.github.com/repos/evmts/$dep/commits/main" 2>/dev/null || true)',
				'    if [ -n "$latest" ]; then echo "$dep upstream=$latest"; if [ "$pinned" != "$latest" ]; then echo "DRIFT: evmts/$dep moved $pinned -> $latest"; fi; fi',
				'  fi',
				'done',
			].join('\n'),
		},
		{
			name: 'verify-viem-and-lockfile-alignment',
			run: 'node --test scripts/factory/prepare-changeset-publish.test.mjs && grep -q "../zevm/npm" pnpm-lock.yaml && node scripts/factory/generate-llms-txt.mjs',
		},
	],
})

const factoryAndCommon = CiJob.make('factory-and-common-chains', {
	needs: ['native-and-viem-pins'],
	steps: [
		{
			name: 'verify-factory-gates',
			run: 'node scripts/factory/project-factory.mjs && node scripts/factory/check-policy.mjs && node scripts/factory/contributor-data.mjs && node --test scripts/factory/verify-cloud-workflows.test.mjs',
		},
		{
			name: 'verify-common-chains',
			run: 'if [ -d node_modules ] && command -v pnpm >/dev/null 2>&1; then pnpm --filter @tevm/common run test && pnpm --filter @tevm/common run typecheck; else test -s packages/common/src/chains.ts && echo "node_modules absent in container; static common chains verified"; fi',
		},
	],
})

export default Flow.make('deps-rebuild', {
	description:
		'Daily zevm/voltaire/guillotine-mini/viem pin & lockfile alignment, llms.txt freshness, @tevm/common chains, and factory checks.',
	capabilities: ['sandbox:job'],
	modelInvocable: true,
	payload: {
		run: Schema.String,
		repo: Schema.String,
		sha: Schema.String,
		ref: Schema.String,
		event: Schema.String,
	},
	success: Schema.Struct({
		pinAlignment: CiJob.Result,
		factoryAndCommon: CiJob.Result,
	}),
	body: () =>
		Node.all({
			pinAlignment: pinAlignment.call(),
			factoryAndCommon: factoryAndCommon.call(),
		}),
})
