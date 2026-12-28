import type { CSSProperties } from 'react'
import { type DocsSiteId, docsSites } from './config'

type SiteLinksProps = {
	current: DocsSiteId
}

/** Show all documentation projects, linking only to live sites. */
export const SiteLinks = ({ current }: SiteLinksProps) => (
	<nav className="constellation" aria-label="tevm documentation sites">
		<p className="constellation__eyebrow">Documentation constellation</p>
		<h2>Find the right surface</h2>
		<div className="constellation__grid">
			{docsSites.map((site, index) => {
				const live = site.status === 'live'
				const Card = live ? 'a' : 'div'
				return (
					<Card
						className="constellation__card"
						href={live ? site.url : undefined}
						key={site.id}
						aria-current={site.id === current ? 'page' : undefined}
						style={{ '--site-order': index } as CSSProperties}
					>
						<span className="constellation__title">
							{site.name}
							{site.id === current ? <small>you are here</small> : null}
						</span>
						<span className="constellation__description">{site.description}</span>
						<span className="constellation__status">{live ? 'Open docs' : 'Planned site'}</span>
					</Card>
				)
			})}
		</div>
	</nav>
)
