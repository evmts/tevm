#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const isNonColocatedJj = existsSync('.jj') && !existsSync('.git')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const jj = (...args) => execFileSync('jj', ['--no-pager', ...args], { encoding: 'utf8' })

const listed = isNonColocatedJj
	? jj('file', 'list').split(/\r?\n/).filter(Boolean)
	: git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)

const findings = []

for (const path of listed) {
	let contents
	try {
		contents = readFileSync(path)
	} catch {
		continue
	}
	if (contents.includes(0)) continue
	const text = contents.toString('utf8')
	if (/^<<<<<<<(?: |$)/m.test(text) || /^>>>>>>>(?: |$)/m.test(text)) {
		findings.push(`${path}: unresolved merge-conflict marker`)
	}
}

const gitlinks = isNonColocatedJj
	? jj('debug', 'tree')
			.split(/\r?\n/)
			.flatMap((line) => {
				const match = /^(.+?): Ok\(Resolved\(Some\(GitSubmodule\(/.exec(line)
				return match ? [match[1]] : []
			})
	: git('ls-files', '-s', '-z')
			.split('\0')
			.filter(Boolean)
			.flatMap((entry) => {
				const match = /^(\d+) [0-9a-f]+ \d+\t(.+)$/.exec(entry)
				return match?.[1] === '160000' ? [match[2]] : []
			})

const declaredGitlinks = []
if (existsSync('.gitmodules')) {
	const text = readFileSync('.gitmodules', 'utf8')
	for (const match of text.matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)) {
		declaredGitlinks.push(match[1])
	}
}

for (const path of gitlinks) {
	if (!declaredGitlinks.includes(path)) findings.push(`${path}: orphaned gitlink is not declared in .gitmodules`)
}

if (findings.length > 0) {
	console.error(`source integrity failed:\n${findings.map((finding) => `- ${finding}`).join('\n')}`)
	process.exitCode = 1
} else {
	console.log(`source integrity ok: ${listed.length} files, ${gitlinks.length} declared gitlinks`)
}
