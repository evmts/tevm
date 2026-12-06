/** The pinned Flows CLI installs its authoring API before loading the graph. */
declare global {
	const Smithers: typeof import('@smthrs/targets').Smithers
}

export {}
