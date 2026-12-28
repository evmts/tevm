/// <reference lib="dom" />
import { commonAbi } from './commonAbi.js'
import { decodeCall, nameError } from './decodeCall.js'
import { classifyFailure } from './describeFailure.js'
import { findRootCause } from './findRootCause.js'
import { MAX_REPLAY_GAS } from './maxReplayGas.js'
import { replayDigest } from './replayDigest.js'
import { runReplay } from './runReplay.js'

/** Longer arguments are cut in the call tree. The JSON file holds the full calldata. */
const CHANGED = 'This file was changed after it was exported.'
const MAX_ARGUMENT = 90

/** @param {string} id */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id))
/** @param {string} id */
const input = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id))

/**
 * Creates an element. Text is always assigned as text, never as markup.
 * @param {string} tag @param {string} [className] @param {string} [text] @param {Node[]} [children]
 */
const element = (tag, className = '', text = '', children = []) => {
	const node = document.createElement(tag)
	if (className) node.className = className
	if (text) node.textContent = text
	node.append(...children)
	return node
}

/** @param {string} id */
const unpack = async (id) => {
	const binary = atob(byId(id).textContent.trim())
	const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
	return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** @type {import('./types.js').ReplayBundle} */
const bundle = JSON.parse(byId('replay').textContent)

/** @param {import('./types.js').CallFrame} frame */
const abiFor = (frame) =>
	/** @type {import('viem').Abi} */ ([
		...(bundle.abis[/** @type {`0x${string}`} */ ((frame.to ?? '').toLowerCase())] ?? []),
		...Object.values(bundle.abis).flat(),
		...commonAbi,
	])

/** @param {import('./types.js').CallFrame} frame */
const nameCall = (frame) => decodeCall(frame.input, abiFor(frame)) ?? decodeCall(frame.input, bundle.guesses ?? [])

/** @param {string} text */
const short = (text) => (text.length > MAX_ARGUMENT ? `${text.slice(0, MAX_ARGUMENT)}…` : text)

/** @param {string} text */
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1)

/** @param {import('./types.js').CallFrame} frame */
const functionName = (frame) => {
	const contract = bundle.names[/** @type {`0x${string}`} */ ((frame.to ?? '').toLowerCase())]
	const called = nameCall(frame)?.name ?? frame.input.slice(0, 10)
	return frame.to ? [contract, called].filter((part) => part && part !== '0x').join('.') : 'constructor'
}

/** @param {import('./types.js').CallFrame} frame @param {Set<unknown>} blamed @param {unknown} failing */
const renderFrame = (frame, blamed, failing) => {
	const args = nameCall(frame)?.args ?? []
	const name = element('code', 'name', '', [element('b', '', functionName(frame) || 'transfer of ETH')])
	if (args.length > 0) name.append(`(${args.map((arg) => `${arg.name}: ${short(arg.value)}`).join(', ')})`)
	const row = element('div', 'call', '', [
		element('span', 'type', frame.type),
		element('code', 'address', frame.to ?? 'new contract'),
		element('span', 'gas', `${BigInt(frame.gasUsed)} gas`),
		name,
	])
	const item = element('li', frame === failing ? 'blamed cause' : blamed.has(frame) ? 'blamed' : '', '', [row])
	if (frame.error) {
		const { text } = classifyFailure(frame, nameError(frame.output ?? '0x', abiFor(frame), bundle.guesses))
		item.append(
			element(
				'p',
				'error',
				`${frame === failing ? 'Failed first: ' : blamed.has(frame) ? 'Then failed: ' : 'Failed, and the caller went on: '}${text}`,
			),
		)
	}
	if (frame.calls?.length)
		item.append(
			element(
				'ol',
				'',
				'',
				frame.calls.map((child) => renderFrame(child, blamed, failing)),
			),
		)
	return item
}

const main = async () => {
	const intact = (await replayDigest(/** @type {any} */ (bundle))) === bundle.digest
	const wasm = await WebAssembly.compile(await unpack('engine'))
	const originalTime = BigInt(bundle.block.timestamp)
	input('gas').value = BigInt(bundle.transaction.gas).toString()
	input('value').value = BigInt(bundle.transaction.value).toString()
	input('time').value = originalTime.toString()

	const match = bundle.receiptMatch
	const doubt =
		match && match.level !== 'exact' && match.level !== 'unverified'
			? ` The recorded run itself did not match the chain. ${match.detail}`
			: ''
	let latest = 0

	/** @param {boolean} original */
	const run = async (original) => {
		const turn = ++latest
		/** @param {string} id */
		const hex = (id) => /** @type {`0x${string}`} */ (`0x${BigInt(input(id).value.trim()).toString(16)}`)
		const verdict = byId('verdict')
		try {
			const changes = original ? {} : { gas: hex('gas'), value: hex('value'), timestamp: hex('time') }
			if (changes.gas && BigInt(changes.gas) > MAX_REPLAY_GAS)
				throw new Error(`Use a gas limit of ${MAX_REPLAY_GAS} or less.`)
			const started = performance.now()
			const result = await runReplay(bundle, wasm, changes)
			// A later run owns the page. Its result must not be replaced by this one.
			if (turn !== latest) return
			const elapsed = Math.max(1, Math.round(performance.now() - started))
			const cause = findRootCause(result.frame)
			const failing = cause?.path.at(-1)
			const decoded = failing && nameError(failing.output ?? '0x', abiFor(failing), bundle.guesses)
			const failure = failing && classifyFailure(failing, decoded)
			const named = decoded?.kind === 'customError' ? decoded : undefined
			const unknown = result.missing.length > 0
			verdict.className =
				unknown || (original && !(intact && result.reproduced && !doubt)) ? 'warning' : failing ? 'reverted' : 'success'
			verdict.textContent = unknown
				? 'Unknown. This change reads state that the replay does not hold.'
				: (named?.name ?? sentence(failure?.text ?? 'The transaction succeeds.'))
			byId('where').textContent =
				failing && !unknown
					? `in ${functionName(failing) || failing.to}${decoded?.isGuess ? '. The error name comes from a public signature list.' : ''}`
					: ''
			byId('values').replaceChildren(
				...(unknown ? [] : (named?.args ?? [])).flatMap((arg) => [
					element('dt', '', arg.name),
					element('dd', '', arg.value),
				]),
			)
			byId('proof').textContent = original
				? !intact
					? CHANGED
					: result.reproduced
						? `Reproduced in ${elapsed} ms: status, gas used, return data and logs match the recorded run. No network requests.${doubt}`
						: `Not reproduced. ${result.differences.join('. ')}`
				: unknown
					? 'What-if run: stopped at the first missing value.'
					: `What-if run: ${result.outcome.status}, ${BigInt(result.outcome.gasUsed)} gas, ${elapsed} ms.${intact ? '' : ` ${CHANGED}`}`
			// The heading can be off screen while the form is in view, so the result is repeated here.
			byId('again').textContent = original
				? ''
				: `${verdict.textContent}${/[.!?]$/.test(verdict.textContent) ? '' : '.'} ${byId('proof').textContent}`
			byId('calls').replaceChildren(...(unknown ? [] : [renderFrame(result.frame, new Set(cause?.path), failing)]))
		} catch (error) {
			if (turn !== latest) return
			for (const id of ['where', 'values', 'calls', 'proof']) byId(id).replaceChildren()
			verdict.className = 'warning'
			verdict.textContent = error instanceof Error ? error.message : String(error)
			byId('again').textContent = original ? '' : verdict.textContent
		}
	}
	byId('form').addEventListener('submit', (event) => {
		event.preventDefault()
		void run(false)
	})
	byId('reset').addEventListener('click', () => {
		input('gas').value = BigInt(bundle.transaction.gas).toString()
		input('value').value = BigInt(bundle.transaction.value).toString()
		input('time').value = originalTime.toString()
		void run(true)
	})
	byId('save').addEventListener('click', () => {
		const link = document.createElement('a')
		link.href = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, '\t')], { type: 'application/json' }))
		link.download = 'revert.tevm.json'
		link.click()
		URL.revokeObjectURL(link.href)
	})
	await run(true)
	document.documentElement.dataset['ready'] = 'true'
}

main().catch((error) => {
	byId('verdict').className = 'warning'
	byId('verdict').textContent =
		`This browser could not run the replay: ${error instanceof Error ? error.message : error}`
})
