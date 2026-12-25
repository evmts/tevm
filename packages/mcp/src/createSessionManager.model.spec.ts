import { describe, expect, it, vi } from 'vitest'
import { createSessionManager } from './createSessionManager.js'

/**
 * Finite-state verification of the session lifecycle in `createSessionManager.js`.
 *
 * `explore` enumerates every reachable state of a small model and checks `violation` on each step.
 * The conformance tests replay every edge on the real manager, then race every pair of calls at each
 * microtask offset. A raced result must equal an interleaving the model allows.
 *
 * Bounds: `BOUNDS`, `RACE_BOUNDS`, `RACE_WINDOW`, and a lifetime of 2 ticks. Assumptions: `tevmClose`
 * succeeds and the clock never runs backwards. The engine is a stub because a native engine cannot
 * be paused at a chosen step. Results hold within these bounds. They are not an unbounded proof.
 */
const engines = vi.hoisted(() => ({ create: (): unknown => undefined }))
vi.mock('@tevm/memory-client', () => ({ createMemoryClient: () => engines.create() }))

const LIFETIME = 2
const BOUNDS = { capacity: 2, creations: 3, queue: 2 }
const RACE_BOUNDS = { capacity: 1, creations: 2, queue: 2 }
/** Microtasks between two raced calls. The race test checks that every internal chain is shorter. */
const RACE_WINDOW = 16
/** Phases in the order a session may move through them. */
const RANK = { admitted: 0, opening: 1, ready: 2, failing: 2, live: 3, draining: 4, closed: 5, rejected: 5 }

type Bounds = typeof BOUNDS
type Fault = 'prune-in-flight' | 'register-after-shutdown'
/** `stale`: `closeAll` ran after admission. `idle`: ticks until expiry. `queue`: accepted, unfinished calls. */
const newSlot = () => ({
	phase: 'admitted' as keyof typeof RANK,
	stale: false,
	idle: 0,
	queue: 0,
	running: 'none' as 'none' | 'busy' | 'settled',
	engine: false,
	// Compared with the real manager, but not part of a state's identity.
	history: { closing: false, started: 0, finished: 0 },
})
type Slot = ReturnType<typeof newSlot>
type State = { slots: Slot[]; refused: number; replies: string[] }

const isPending = (s: Slot) => RANK[s.phase] < RANK.live
const isEnded = (s: Slot) => RANK[s.phase] === RANK.closed
const isAdmitted = (s: Slot) => RANK[s.phase] <= RANK.live
const slotKey = ({ history, ...s }: Slot) => JSON.stringify({ ...s, idle: s.phase === 'live' ? s.idle : 0 })
const keyOf = (state: State) => state.slots.map(slotKey).join()

/** The step the manager takes on its own once the promise it awaits settles, if there is one. */
const internalStep = (slot: Slot, fault?: Fault): (() => void) | undefined => {
	const { phase, stale, running, queue } = slot
	const to = (change: Partial<Slot>) => Object.assign(slot, change)
	if (phase === 'admitted') return () => to({ phase: stale ? 'rejected' : 'opening', engine: !stale })
	const refused = stale && fault !== 'register-after-shutdown'
	if (phase === 'ready') return () => to({ phase: refused ? 'rejected' : 'live', idle: LIFETIME })
	if (phase === 'failing') return () => to({ phase: 'rejected' })
	if (phase === 'draining' && queue === 0) return () => to({ phase: 'closed' })
	if (isEnded(slot) || queue === 0 || running === 'busy') return undefined
	if (running === 'none') return () => to({ running: 'busy' }).history.started++
	return () => to({ running: 'none', queue: queue - 1, idle: LIFETIME }).history.finished++
}

/** Apply `action`, written as `kind` or `kind slot`, to a copy of `state`. */
const step = (state: State, action: string, bounds: Bounds, fault?: Fault): State => {
	const next = structuredClone(state)
	const { slots, replies } = next
	const [kind = '', index] = action.split(' ')
	const slot = slots[Number(index)] as Slot
	if (['create', 'size', 'get', 'work'].includes(kind))
		for (const s of slots)
			if (s.phase === 'live' && s.idle === 0 && (s.queue === 0 || fault === 'prune-in-flight')) s.phase = 'closed'
	if (kind === 'create') {
		if (slots.filter(isAdmitted).length >= bounds.capacity) next.refused++
		else slots.push(newSlot())
	} else if (kind === 'closeAll') {
		for (const s of slots) {
			if (isPending(s)) s.stale = true
			if (s.phase === 'live') s.phase = 'draining'
		}
	} else if (kind === 'tick') for (const s of slots) s.idle = Math.max(0, s.idle - 1)
	else if (kind === 'size') replies.push(`size ${slots.filter((s) => s.phase === 'live').length}`)
	else if (kind === 'internal') internalStep(slot, fault)?.()
	else if (kind === 'ready') slot.phase = 'ready'
	else if (kind === 'fail') slot.phase = 'failing'
	else if (kind === 'finish') slot.running = 'settled'
	else if (kind === 'close') {
		if (slot.phase === 'live') Object.assign(slot, { phase: 'draining' }).history.closing = true
	} else {
		replies.push(slot.phase === 'live' ? action : 'unknown')
		if (slot.phase === 'live') Object.assign(slot, { idle: LIFETIME, queue: slot.queue + Number(kind === 'work') })
	}
	return next
}

const internalActions = (state: State, fault?: Fault) =>
	state.slots.flatMap((slot, index) => (internalStep(slot, fault) ? [`internal ${index}`] : []))

/** Public calls and engine or work settlements the bounds allow in `state`. */
const publicActions = ({ slots }: State, { capacity, creations, queue }: Bounds) => {
	// Past the creation bound, only try a create that is certain to be refused.
	const kept = slots.filter((s) => isAdmitted(s) && (isPending(s) || s.idle + s.queue > 0))
	const create = slots.length < creations || kept.length >= capacity ? ['create'] : []
	const perSlot = slots.flatMap((s, index) => {
		const kinds = s.phase === 'opening' ? ['ready', 'fail'] : s.running === 'busy' ? ['finish'] : []
		if (!isPending(s) && s.phase !== 'rejected') kinds.push(...(s.queue < queue ? ['work'] : []), 'get', 'close')
		return kinds.map((kind) => `${kind} ${index}`)
	})
	return [...create, 'closeAll', 'tick', 'size', ...perSlot]
}

/** Take internal steps until the manager waits for a caller or an engine. */
const settle = (state: State, bounds: Bounds, fault?: Fault): State => {
	const [next] = internalActions(state, fault)
	return next ? settle(step(state, next, bounds, fault), bounds, fault) : state
}

/** The safety property that the step from `before` to `after` breaks, if any. */
const violation = (before: State, after: State, bounds: Bounds) => {
	if (after.slots.filter(isAdmitted).length > bounds.capacity) return 'admitted sessions exceed capacity'
	for (const [index, slot] of after.slots.entries()) {
		const previous = before.slots[index] ?? slot
		if (isEnded(slot) && slot.queue > 0) return 'engine closed under accepted work'
		if (slot.phase === 'live' && slot.stale) return 'session registered after shutdown'
		if (RANK[slot.phase] < RANK[previous.phase]) return 'phase moved backwards'
		if (isEnded(previous) && slotKey(slot) !== slotKey(previous)) return 'ended session changed'
	}
	return undefined
}

/** Breadth-first search, so a reported counterexample is a shortest one. */
const explore = (bounds: Bounds, internal: boolean, fault?: Fault) => {
	const visits = [{ state: { slots: [], refused: 0, replies: [] } as State, path: [] as string[] }]
	const seen = new Set([''])
	let edges = 0
	for (const { state, path } of visits)
		for (const action of [...publicActions(state, bounds), ...(internal ? internalActions(state, fault) : [])]) {
			const stepped = step(state, action, bounds, fault)
			const visit = { state: internal ? stepped : settle(stepped, bounds, fault), path: [...path, action] }
			const reason = violation(state, visit.state, bounds)
			edges++
			if (reason) return { visits, edges, failure: { reason, path: visit.path } }
			if (!seen.has(keyOf(visit.state))) visits.push(visit)
			seen.add(keyOf(visit.state))
		}
	return { visits, edges, failure: undefined }
}

const newAttempt = () => ({
	outcome: 'pending',
	handle: '',
	engine: false,
	closing: false,
	stopped: false,
	closes: 0,
	started: 0,
	finished: 0,
	closed: 0,
	settleReady: (_error?: Error) => {},
	settleWork: undefined as ((error?: Error) => void) | undefined,
})
type Attempt = ReturnType<typeof newAttempt>

/** Drive the real manager with the model's actions and record what a caller can observe. */
const createHarness = (bounds: Bounds) => {
	let clock = 0
	const attempts: Attempt[] = []
	const replies: string[] = []
	const broken: string[] = []
	const check = (holds: boolean, rule: string) => void (holds || broken.push(rule))
	const manager = createSessionManager({ now: () => clock, idleTtlMs: LIFETIME, maximumSessions: bounds.capacity })
	const slots = () => attempts.filter(({ outcome }) => outcome !== 'refused')
	engines.create = () => {
		const owner = attempts.find(({ outcome, engine }) => outcome === 'pending' && !engine) as Attempt
		owner.engine = true
		check(!owner.stopped, 'no engine opens after a shutdown')
		const ready = new Promise<void>((resolve, reject) => {
			owner.settleReady = (error) => (error ? reject(error) : resolve())
		})
		const tevmClose = async () => {
			owner.closes++
			check(!owner.settleWork, 'no engine closes while its work runs')
		}
		return { owner, tevmReady: () => ready, getChainId: async () => 1, getBlockNumber: async () => 0n, tevmClose }
	}
	const calls: Record<string, (attempt: Attempt) => unknown> = {
		create: () => {
			const attempt = newAttempt()
			attempts.push(attempt)
			manager.createLocal().then(
				({ handle }) => Object.assign(attempt, { outcome: 'ok', handle }),
				({ message }) =>
					Object.assign(attempt, { outcome: message.startsWith('Session limit') ? 'refused' : 'rejected' }),
			)
		},
		ready: (attempt) => attempt.settleReady(),
		fail: (attempt) => attempt.settleReady(new Error('engine failed')),
		// Alternate failure and success. A rejected call must release the queue like a resolved one.
		finish: (attempt) => attempt.settleWork?.(attempt.started % 2 ? new Error('work failed') : undefined),
		tick: () => clock++,
		size: () => replies.push(`size ${manager.size()}`),
		get: (attempt) => check(Object(manager.get(attempt.handle)).owner === attempt, 'a handle reaches its own engine'),
		work: (attempt) => {
			const run = manager.withSession(attempt.handle, (client) => {
				const exclusive = Object(client).owner === attempt && !attempt.settleWork && attempt.closes === 0
				check(exclusive, 'work runs alone on its own open engine')
				attempt.started++
				return new Promise<void>((resolve, reject) => {
					attempt.settleWork = (error) => {
						attempt.settleWork = undefined
						if (error) reject(error)
						else resolve()
					}
				})
			})
			const finish = () => attempt.finished++
			run.then(finish, finish)
		},
		close: async (attempt) => {
			attempt.closing = true
			if (await manager.close(attempt.handle)) attempt.closed++
		},
		// `closeAll` does not wait for a session an earlier `close` or `closeAll` still drains, so skip those.
		closeAll: async () => {
			const found = slots().filter(({ closing, closes }) => !closing && closes === 0)
			for (const attempt of found) Object.assign(attempt, { stopped: true, closing: attempt.outcome === 'ok' })
			await manager.closeAll()
			const ended = found.every(({ engine, closes }) => closes === Number(engine))
			check(ended, 'closeAll waits for the sessions it found')
		},
	}
	const apply = (action: string) => {
		const [kind = '', index] = action.split(' ')
		const call = () => calls[kind]?.(slots()[Number(index)] as Attempt)
		if (kind !== 'get' && kind !== 'work') return void call()
		try {
			call()
			replies.push(action)
		} catch {
			replies.push('unknown')
		}
	}
	const observe = () => {
		const seen = slots().map((a) => [a.outcome, a.engine, a.closes, a.started, a.finished, a.closed])
		return JSON.stringify([attempts.length - seen.length, replies, seen, broken])
	}
	return { apply, observe }
}

/** The model's prediction for `observe`. A created engine closes exactly once, when its session ends. */
const predict = ({ refused, replies, slots }: State) => {
	const seen = slots.map((slot) => {
		const { closing, started, finished } = slot.history
		const outcome = isPending(slot) ? 'pending' : slot.phase === 'rejected' ? 'rejected' : 'ok'
		return [
			outcome,
			slot.engine,
			Number(slot.engine && isEnded(slot)),
			started,
			finished,
			Number(closing && isEnded(slot)),
		]
	})
	return JSON.stringify([refused, replies, seen, []])
}

/** Run every queued microtask. */
const drain = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Replay `path` on a new manager. Returns the first step where the real manager leaves the model. */
const replay = async (path: string[], bounds: Bounds, fault?: Fault) => {
	const { apply, observe } = createHarness(bounds)
	let state: State = { slots: [], refused: 0, replies: [] }
	for (const [index, action] of path.entries()) {
		apply(action)
		await drain()
		state = settle(step(state, action, bounds, fault), bounds, fault)
		if (observe() !== predict(state)) return { trace: path.slice(0, index + 1), real: observe(), model: predict(state) }
	}
	return undefined
}

/** Every settled result of `second` landing before, between or after the internal steps of `first`. */
const interleavings = (state: State, first: string, second: string, bounds: Bounds) => {
	const between = [step(state, first, bounds)]
	const results = new Set<string>()
	for (const current of between) {
		results.add(predict(settle(step(current, second, bounds), bounds)))
		between.push(...internalActions(current).map((action) => step(current, action, bounds)))
	}
	return results
}

/** Issue `second` `offset` microtasks after `first`. Returns what is seen just before it and at the end. */
const race = async (path: string[], first: string, second: string, offset: number) => {
	const { apply, observe } = createHarness(RACE_BOUNDS)
	for (const action of path) {
		apply(action)
		await drain()
	}
	apply(first)
	for (let turn = 0; turn < offset; turn++) await null
	const before = observe()
	apply(second)
	await drain()
	return { before, after: observe() }
}

describe('session lifecycle model', () => {
	it('holds every safety property in every reachable interleaving', () => {
		const { visits, edges, failure } = explore(BOUNDS, true)
		expect(failure).toBeUndefined()
		// The search is not vacuous: it reaches every phase and a full queue on a closing session.
		const slots = visits.flatMap(({ state }) => state.slots)
		expect(new Set(slots.map(({ phase }) => phase))).toEqual(new Set(Object.keys(RANK)))
		expect(slots.some(({ phase, queue }) => phase === 'draining' && queue === BOUNDS.queue)).toBe(true)
		expect([visits.length, edges]).toEqual([26725, 316325])
	})

	it('ends every session after a shutdown once engines and work settle', () => {
		for (const { state } of explore(BOUNDS, false).visits) {
			let current = settle(step(state, 'closeAll', BOUNDS), BOUNDS)
			const next = () => publicActions(current, BOUNDS).find((action) => /^(ready|finish)/.test(action))
			for (let action = next(); action; action = next()) current = settle(step(current, action, BOUNDS), BOUNDS)
			expect(current.slots.every(isEnded)).toBe(true)
		}
	})
})

describe('createSessionManager conforms to the model', () => {
	it('matches every edge between settled states', async () => {
		const { visits, edges } = explore(BOUNDS, false)
		for (const { state, path } of visits) {
			// This suffix identifies the state the edge ends in: what is registered and when it expires.
			const probes = [
				'size',
				'tick',
				'size',
				'tick',
				'size',
				...publicActions(state, BOUNDS).filter((action) => action.startsWith('get')),
			]
			for (const action of publicActions(state, BOUNDS)) {
				const divergence = await replay([...path, action, ...probes], BOUNDS)
				if (divergence) expect.fail(JSON.stringify(divergence))
			}
		}
		expect([visits.length, edges]).toEqual([2053, 22839])
	})

	it('linearizes every pair of calls at every microtask offset', async () => {
		let races = 0
		for (const { state, path } of explore(RACE_BOUNDS, false).visits) {
			const actions = publicActions(state, RACE_BOUNDS)
			for (const [first, second] of actions.flatMap((a) => actions.map((b) => [a, b] as const))) {
				// One promise settles once.
				if (/^(ready|fail|finish)/.test(first) && /^(ready|fail|finish)/.test(second)) continue
				const allowed = interleavings(state, first, second, RACE_BOUNDS)
				const alone = predict(settle(step(state, first, RACE_BOUNDS), RACE_BOUNDS))
				for (let offset = 0; offset <= RACE_WINDOW; offset++) {
					const { before, after } = await race(path, first, second, offset)
					if (!allowed.has(after))
						expect.fail(JSON.stringify({ path, first, second, offset, after, allowed: [...allowed] }))
					if (offset === RACE_WINDOW) expect(before).toBe(alone)
					races++
				}
			}
		}
		expect(races).toBe(112132)
	})

	it.each<[Fault, string, string[]]>([
		['prune-in-flight', 'engine closed under accepted work', ['create', 'ready 0', 'work 0', 'tick', 'tick', 'create']],
		['register-after-shutdown', 'session registered after shutdown', ['create', 'closeAll', 'ready 0']],
	])('refuses the invalid transition %s', async (fault, reason, path) => {
		expect(explore(BOUNDS, false, fault).failure).toEqual({ reason, path })
		// The real manager follows the correct model here and leaves the faulty one at its last step.
		expect(await replay(path, BOUNDS)).toBeUndefined()
		expect((await replay(path, BOUNDS, fault))?.trace).toEqual(path)
	})
})
