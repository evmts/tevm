/** Bind copy feedback and keep a selectable copy available if the browser blocks clipboard access. */
export function setupClipboard(app: HTMLElement) {
	const copyBtn = app.querySelector<HTMLButtonElement>('.btn-copy')!
	const shareBtn = app.querySelector<HTMLButtonElement>('.btn-share')!
	const dismiss = app.querySelector<HTMLButtonElement>('.btn-dismiss')!
	const fallback = app.querySelector<HTMLElement>('.copy-fallback')!
	const field = app.querySelector<HTMLTextAreaElement>('.copy-value')!
	const status = app.querySelector<HTMLElement>('.copy-status')!
	let request = 0
	let trigger = copyBtn
	let timer: ReturnType<typeof setTimeout>

	function clear() {
		request++
		clearTimeout(timer)
		copyBtn.textContent = 'Copy file'
		shareBtn.textContent = 'Share'
		status.textContent = ''
		fallback.hidden = true
		field.value = ''
	}

	dismiss.onclick = () => {
		clear()
		trigger.focus()
	}

	async function copy(kind: 'file' | 'link', text: string) {
		clear()
		const current = request
		trigger = kind === 'file' ? copyBtn : shareBtn
		try {
			await navigator.clipboard.writeText(text)
		} catch {
			if (current !== request) return
			status.textContent = `Clipboard unavailable. Copy the selected ${kind} manually.`
			field.value = text
			fallback.hidden = false
			field.focus()
			field.select()
			return
		}
		if (current !== request) return
		trigger.textContent = kind === 'file' ? 'Copied ✓' : 'Link copied ✓'
		timer = setTimeout(clear, 1500)
	}

	return { copyBtn, shareBtn, copy, clear }
}
