/**
 * Adapter for the existing Vocs site: marks its tevm samples as cells once React
 * owns them, so hydration never sees a changed tree. cells.js does the rest.
 */
const isSample = (block) => /from ['"]tevm(\/[\w-]+)?['"]/.test(block.textContent)
const samples = () => [...document.querySelectorAll('article pre, main pre')].filter(isSample)
const hydrated = (block) => Object.keys(block).some((key) => key.startsWith('__react'))

const mark = () => {
	for (const block of samples())
		if (hydrated(block) && !block.closest('[data-tevm-cell]')) block.parentElement.setAttribute('data-tevm-cell', '')
}
const untilHydrated = async () => {
	const deadline = performance.now() + 5000
	while (!samples().every(hydrated) && performance.now() < deadline) await new Promise(requestAnimationFrame)
}

await untilHydrated()
mark()
new MutationObserver(mark).observe(document.body, { childList: true, subtree: true })
await import('./cells.js')
