// Runs after plan.mjs in the same inline module. All text reaches the DOM through textContent.
const graph = decode(JSON.parse(document.getElementById('index').textContent))
const input = document.getElementById('change')
const status = document.getElementById('status')
const result = document.getElementById('result')

const el = (tag, props = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), props)
	node.append(...children)
	return node
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const section = (title, ...children) => [el('h2', { textContent: title }), ...children]
const list = (items) => el('ul', {}, ...items.map((item) => el('li', {}, ...item)))
const code = (text) => el('code', { textContent: text })
const copy = (text, label) => {
	const button = el('button', { type: 'button', textContent: 'Copy' })
	button.setAttribute('aria-label', `Copy: ${label}`)
	button.onclick = async () => {
		try {
			await navigator.clipboard.writeText(text)
			button.textContent = 'Copied'
		} catch {
			button.textContent = 'Select the text to copy'
		}
	}
	return button
}

const render = () => {
	const text = input.value
	if (!text.trim()) {
		status.textContent = 'Nothing pasted yet.'
		result.replaceChildren()
		return
	}
	const p = plan(graph, text)
	status.textContent = p.empty
		? 'No change recognized. Paste a unified diff, a repository path, or an exported name.'
		: `Run ${p.tests.length} of ${p.totalTests} test files.${p.unwitnessed.length ? ` No test uses ${plural(p.unwitnessed.length, 'changed symbol')}.` : ''}`
	const out = []
	if (p.unknown.length) out.push(...section('Not found on main', list(p.unknown.map((u) => [code(u)]))))
	if (p.unwitnessed.length)
		out.push(
			...section(
				'Write a test first',
				el('p', { textContent: 'No package test uses these, so a wrong result here goes unnoticed.' }),
				list(p.unwitnessed.map((u) => [code(u.name), ` in ${u.path}`])),
			),
		)
	if (p.notes.length)
		out.push(
			...section(
				'Before you open a pull request',
				list(p.notes.map((n) => [n.path ? code(n.path) : '', n.path ? ' ' : '', n.text])),
			),
		)
	if (p.commands.length)
		out.push(
			...section(
				'Commands, in order',
				el(
					'ol',
					{},
					...p.commands.map((c) =>
						el(
							'li',
							{},
							el('div', { className: 'head' }, el('span', { textContent: c.why }), copy(c.run, c.why)),
							el('pre', { textContent: c.run }),
							...(c.warn ? [el('p', { className: 'warn', textContent: c.warn })] : []),
						),
					),
				),
			),
		)
	if (p.loadOnly.length)
		out.push(
			el('p', {
				className: 'dim',
				textContent: `${plural(p.loadOnly.length, 'more test file')} only import a module you changed. They can break if importing it throws.`,
			}),
		)
	result.replaceChildren(...out)
}

let timer
input.oninput = () => {
	clearTimeout(timer)
	timer = setTimeout(render, 60)
}
document.getElementById('example').onclick = () => {
	input.value = 'packages/server/src/internal/validateLimit.js\ncreateZevmEngine'
	render()
	input.focus()
}
document.getElementById('link').onclick = async (event) => {
	location.hash = `q=${encodeURIComponent(input.value)}`
	try {
		await navigator.clipboard.writeText(location.href)
		event.target.textContent = 'Link copied'
	} catch {
		event.target.textContent = 'Link is in the address bar'
	}
}
const fromHash = () => {
	if (!location.hash.startsWith('#q=')) return
	try {
		input.value = decodeURIComponent(location.hash.slice(3))
	} catch {
		status.textContent = 'This link is damaged. Paste the change instead.'
		return
	}
	render()
}
addEventListener('hashchange', fromHash)
document.getElementById('tool').hidden = false
fromHash()
if (!location.hash) render()
document.documentElement.dataset.ready = 'true'
