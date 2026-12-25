import { mined } from './chain.js'

const has = (text, token) => new RegExp(`(?<![0-9a-z])(0x)?${token.replace(/^0x/i, '')}(?![0-9a-z])`, 'i').test(text)

/** One scorer for all three reports: it reads the text a developer would read, never internal fields. */
export function scoreText(text, truth, contracts) {
	if (!text) return { located: false, facts: false }
	const name = Object.entries(contracts).find(([a]) => a.toLowerCase() === truth.where.toLowerCase())?.[1].name
	const lines = text.split('\n')
	// The culprit must be the innermost frame named, not merely mentioned.
	const frames = lines.filter((l) => l.trimStart().startsWith('at '))
	const last = (frames.at(-1) ?? '').split(' > ').at(-1)
	const located =
		has(last, truth.where) || (name !== undefined && new RegExp(`\\b${name}\\b`).test(last.split(' (')[0]))
	return { located, facts: (truth.facts ?? []).length > 0 && truth.facts.every((fact) => has(text, fact)) }
}

/** Replays each remedy as real state plus a mined transaction; bounds must also fail one step away. */
export async function checkRemedies(chain, call, explanation) {
	let sound = 0
	let tight = 0
	let total = 0
	const bad = []
	for (const all of explanation?.remedies ?? []) {
		total++
		// A bound compared with the clock is stale by the time a transaction is mined, so give it an hour of slack.
		// `passes` and `fails` are adjacent, so their signed distance is one unit of the (possibly packed) field.
		const hour = (r) => (r.edit.value - r.failing.value) * 3600n
		const late = (r) => (r.clock ? { ...r.edit, value: r.edit.value + hour(r) } : r.edit)
		const early = (r) => (r.clock ? { ...r.failing, value: r.failing.value - hour(r) } : r.failing)
		// The text must state the value that was tested, in the units of the input.
		for (const r of all)
			if (r.kind === 'calldata' && /^\d+$/.test(r.passes) && BigInt(r.passes) !== r.edit.value)
				bad.push(`text says ${r.input} ${r.passes}, tested ${r.edit.value}`)
		if (await mined(chain, call, all.map(late))) sound++
		else bad.push(all.map((r) => `${r.input} ${r.relation} ${r.passes}`).join(' AND '))
		let fails = true
		for (const r of all)
			fails &&= !(await mined(
				chain,
				call,
				all.map((o) => (o === r ? early(o) : late(o))),
			))
		if (fails) tight++
		else bad.push(`not tight: ${all.map((r) => `${r.input} fails ${r.fails}`).join()}`)
	}
	return { sound, tight, total, bad }
}
