import { execFileSync } from 'node:child_process'
import { copyFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, existsSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const generate = (cwd) => {
	for (const script of ['generate:dist', 'generate:types']) {
		execFileSync('pnpm', ['run', script], { cwd, stdio: 'inherit' })
	}
}

/** Check committed facade artifacts against a clean emit of the candidate's entry points. */
export function checkFacade(dir, emit = generate) {
	const options = { cwd: dir, exclude: ['node_modules', 'docs'] }
	const sources = globSync('**/index.ts', options)
	const outputs = globSync('**/index.{js,cjs,js.map,cjs.map,d.ts,d.cts}', options)
	// Stay below the facade so its installed dependencies resolve normally.
	// Copy only inputs so an obsolete output cannot survive regeneration.
	const scratch = mkdtempSync(join(dir, '.tmp-facade-'))
	try {
		for (const file of ['package.json', 'tsconfig.json', 'tsup.config.js', ...sources]) {
			mkdirSync(dirname(join(scratch, file)), { recursive: true })
			copyFileSync(join(dir, file), join(scratch, file))
		}
		emit(scratch)
		const expected = sources.flatMap((file) =>
			['js', 'cjs', 'js.map', 'cjs.map', 'd.ts', 'd.cts'].map((ext) => file.replace(/\.ts$/, `.${ext}`)),
		)
		for (const file of new Set([...expected, ...outputs])) {
			if (!readFileSync(join(dir, file)).equals(readFileSync(join(scratch, file)))) {
				throw new Error(`Stale facade artifact: tevm/${file}`)
			}
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true })
	}
}

if (
	process.argv[1] &&
	existsSync(process.argv[1]) &&
	realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
	checkFacade(resolve('tevm'))
}
