// Root Nx policy for the two projects whose emit differs from library dist/.
// Leave their pnpm scripts and the inferred workspace dependency graph intact.
const { posix } = require('node:path')

const facadeInputs = [
	'sharedGlobals',
	'buildConfigs',
	'{projectRoot}/package.json',
	'{projectRoot}/tsconfig.json',
	'{projectRoot}/index.ts',
	'{projectRoot}/*/index.ts',
]
const entries = (...suffixes) =>
	suffixes.flatMap((suffix) => [`{projectRoot}/index.${suffix}`, `{projectRoot}/*/index.${suffix}`])

const facade = {
	'build:dist': {
		inputs: [...facadeInputs, 'outputsDist'],
		outputs: entries('js', 'cjs', 'js.map', 'cjs.map'),
	},
	'build:types': {
		inputs: [...facadeInputs, 'outputsDts'],
		outputs: entries('d.ts', 'd.cts'),
	},
	typecheck: { inputs: [...facadeInputs, 'outputsDts'] },
}

const portal = {
	'build:dist': {
		inputs: [
			'production',
			'outputsDist',
			'{projectRoot}/index.html',
			'{projectRoot}/public/**/*',
			'{projectRoot}/src/generated/factory-data.json',
			'{workspaceRoot}/docs/node/public/tevm-logo-dark.png',
		],
		dependsOn: ['^build:dist', '^build:types'],
		outputs: ['{projectRoot}/dist'],
	},
	// Both package scripts invoke vite build. Share a single writer and cache entry.
	'build:app': { executor: 'nx:noop', dependsOn: ['build:dist'], outputs: [], cache: false },
}

exports.createNodesV2 = [
	'{tevm,sites/contributor}/package.json',
	(files) => files.map((file) => {
		const root = posix.dirname(file)
		const targets = root === 'tevm' ? facade : portal
		return [file, { projects: { [root]: { root, targets } } }]
	}),
]
