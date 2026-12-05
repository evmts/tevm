import { useSyncExternalStore } from 'react'

/** Create a small external React store with an imperative snapshot accessor. */
export function createStore<State>(
	initialize: (set: (update: Partial<State> | ((state: State) => Partial<State>)) => void) => State,
) {
	const listeners = new Set<() => void>()
	const subscribe = (listener: () => void) => {
		listeners.add(listener)
		return () => listeners.delete(listener)
	}
	const getState = () => state
	const setState = (update: Partial<State> | ((state: State) => Partial<State>)) => {
		state = { ...state, ...(typeof update === 'function' ? update(state) : update) }
		for (const listener of listeners) listener()
	}
	let state = initialize(setState)
	return Object.assign(() => useSyncExternalStore(subscribe, getState), { getState, setState })
}
