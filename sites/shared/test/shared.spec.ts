import { readFileSync } from 'node:fs'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { expect, test } from 'vitest'
import { createDocsConfig, docsSites } from '../src/config'
import { SiteLinks } from '../src/SiteLinks'

type Props = { children?: ReactNode; className?: string; href?: string; 'aria-current'?: string }

const elements = (node: ReactNode): ReactElement<Props>[] =>
	Children.toArray(node).flatMap((child) =>
		isValidElement<Props>(child) ? [child, ...elements(child.props.children)] : [],
	)

test('All docs keeps existing navigation and lists only live destinations', () => {
	const start = { text: 'Start', link: '/getting-started' }
	const { topNav } = createDocsConfig({ siteId: 'core', description: '', sidebar: [], topNav: [start] })
	const live = docsSites.filter((site) => site.status === 'live')
	expect(topNav).toEqual([
		start,
		{ text: 'All docs', items: live.map(({ label, url }) => ({ text: label, link: url })) },
	])
})

test('the directory keeps planned names and labels without making those cards links', () => {
	const tree = elements(SiteLinks({ current: 'core' }))
	const cards = tree.filter(({ props }) => props.className === 'constellation__card')
	expect(cards).toHaveLength(docsSites.length)
	for (const [index, site] of docsSites.entries()) {
		const card = cards[index]
		const live = site.status === 'live'
		expect(card.type).toBe(live ? 'a' : 'div')
		expect(card.props.href).toBe(live ? site.url : undefined)
		expect(card.props['aria-current']).toBe(site.id === 'core' ? 'page' : undefined)
		const labels = elements(card.props.children).flatMap(({ props }) => Children.toArray(props.children))
		expect(labels).toContain(site.name)
		expect(labels).toContain(live ? 'Open docs' : 'Planned site')
	}
})

test.each(docsSites)('the visible and accessible current site agree with the $id page title', ({ id }) => {
	const { title } = createDocsConfig({ siteId: id, description: '', sidebar: [], topNav: [] })
	const tree = elements(SiteLinks({ current: id }))
	const current = tree.filter(({ props }) => props['aria-current'] !== undefined)
	expect(current).toMatchObject([{ props: { className: 'constellation__card', 'aria-current': 'page' } }])
	expect(tree.filter(({ props }) => props.children === 'you are here')).toHaveLength(1)

	const labels = current
		.flatMap(({ props }) => elements(props.children))
		.flatMap(({ props }) => Children.toArray(props.children))
	expect(labels).toContain(title)
	expect(labels).toContain('you are here')
})

test('the dark text accent is scoped to the hero eyebrow and docs directory', () => {
	const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
	const selectors =
		[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, , body]) =>
			body.includes('--constellation-accent: #b8b7ff'),
		)?.[1] ?? ''
	expect(selectors).toContain('[data-vocs-theme="dark"]')
	expect(selectors).toContain('.dark')
	expect(selectors).toContain('.core-hero__eyebrow')
	expect(selectors).toContain('.constellation')
	expect(selectors).not.toContain('.core-button')
})
