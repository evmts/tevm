import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Box, Text } from 'ink'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Creating } from '../components/Creating.js'
import { FancyCreateTitle } from '../components/FancyCreateTitle.js'
import { InteractivePrompt } from '../components/InteractivePrompt.js'
import RawOutput from '../components/RawOutput.js'
import type { State } from '../state/State.js'
import { useStore } from '../state/Store.js'
import { args } from '../utils/create-args.js'
import { options } from '../utils/create-options.js'
import { formatJsonFailure, formatJsonSuccess } from '../utils/output.js'

export { args, options }

type Props = {
	options: z.infer<typeof options>
	args: z.infer<typeof args>
}

export const description = 'Create a new TEVM project\nExample: tevm create my-tevm-app --skip-prompts'

const TSCONFIG_TEMPLATE = `{
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "target": "ES2022",
    "strict": true,
    "plugins": [{ "name": "@tevm/ts-plugin" }]
  },
  "include": ["src"]
}
`

const COUNTER_SOL_TEMPLATE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;

    function setNumber(uint256 newNumber) public {
        number = newNumber;
    }

    function increment() public {
        number++;
    }
}
`

const FOUNDRY_TOML = `[profile.default]
src = "src"
out = "out"
libs = ["lib"]
`

const HARDHAT_CONFIG = `export default {
  solidity: '0.8.28',
  paths: { sources: './src' },
}
`

function writeIfMissing(filePath: string, content: string): void {
	if (!existsSync(filePath)) {
		writeFileSync(filePath, content)
	}
}

function scaffoldProjectFiles(projectName: string, framework: string): string {
	const packageName = path
		.basename(projectName)
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '-')
	const projectPath = path.resolve(projectName)
	const srcPath = path.join(projectPath, 'src')

	mkdirSync(srcPath, { recursive: true })
	writeIfMissing(
		path.join(projectPath, 'package.json'),
		`${JSON.stringify(
			{
				name: packageName,
				type: 'module',
				scripts: { build: 'tevm generate contract' },
				dependencies: { tevm: '^2.0.0', viem: '^2.58.10' },
				devDependencies: {
					'@tevm/base-bundler': 'latest',
					'@tevm/bundler-cache': 'latest',
					'@tevm/config': 'latest',
					'@tevm/ts-plugin': 'latest',
					solc: '^0.8.39',
					typescript: '^6.0.3',
				},
			},
			null,
			2,
		)}\n`,
	)
	writeIfMissing(path.join(projectPath, 'tsconfig.json'), TSCONFIG_TEMPLATE)
	writeIfMissing(path.join(projectPath, 'tevm.config.json'), '{}\n')
	writeIfMissing(path.join(srcPath, 'Counter.sol'), COUNTER_SOL_TEMPLATE)
	writeIfMissing(path.join(projectPath, 'README.md'), `# ${path.basename(projectName)}\n\nGenerated with Tevm.\n`)

	if (framework === 'foundry') {
		writeIfMissing(path.join(projectPath, 'foundry.toml'), FOUNDRY_TOML)
	} else if (framework === 'hardhat') {
		writeIfMissing(path.join(projectPath, 'hardhat.config.js'), HARDHAT_CONFIG)
	}
	return projectPath
}

export default function Create({ options, args: [defaultName] }: Props) {
	const createdRef = useRef(false)
	const [creationError, setCreationError] = useState<Error>()
	const json = process.env['TEVM_JSON'] === 'true'
	const direct = options.skipPrompts || json

	useEffect(() => {
		useStore.setState({
			name: defaultName,
			currentStep: 0,
			path: path.resolve(defaultName),
			nameInput: '',
			framework: options.template,
			useCase: 'ui',
			packageManager: 'npm',
			noGit: false,
			noInstall: false,
			currentPage: direct ? 'creating' : 'interactive',
			walletConnectProjectId: '',
		} satisfies State)
	}, [defaultName, direct, options.template])

	const store = useStore()
	const currentPage = direct && store.currentPage === 'interactive' ? 'creating' : store.currentPage

	useEffect(() => {
		if (store.currentPage !== 'creating' || createdRef.current) return
		createdRef.current = true
		try {
			const projectPath = scaffoldProjectFiles(store.name || defaultName, store.framework)
			useStore.setState({ path: projectPath, currentPage: 'complete' })
		} catch (error) {
			process.exitCode = 1
			setCreationError(error instanceof Error ? error : new Error(String(error)))
		}
	}, [defaultName, store.currentPage, store.framework, store.name])

	if (creationError) {
		return json ? (
			<RawOutput value={formatJsonFailure('create', creationError)} exitCode={1} />
		) : (
			<Text color="red">{creationError.message}</Text>
		)
	}

	if (json) {
		return currentPage === 'complete' ? <RawOutput value={formatJsonSuccess('create', { path: store.path })} /> : null
	}

	const pages = {
		interactive: <InteractivePrompt defaultName={defaultName} store={store} />,
		creating: <Creating store={store} />,
		complete: <Text>Created {store.path}</Text>,
	}

	return (
		<Box display="flex" flexDirection="column">
			<FancyCreateTitle key={currentPage} loading={currentPage === 'creating'} />
			{pages[currentPage]}
		</Box>
	)
}
