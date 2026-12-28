import { formatAbi } from '@tevm/utils'
import { describe, expect, it } from 'vitest'
import { createContract } from '../createContract.js'
import { dummyAbi } from '../test/fixtures.js'
import { eventsFactory } from './eventFactory.js'

const contract = createContract({
	humanReadableAbi: formatAbi(dummyAbi),
	name: 'DummyContract',
})

const dummyAbiNoEvent = dummyAbi.filter((abi) => abi.type !== 'event')

const contractNoEvent = createContract({
	humanReadableAbi: formatAbi(dummyAbiNoEvent),
	name: 'DummyContract',
})

describe(eventsFactory.name, () => {
	it('should generate event filter parameters', () => {
		const eventFilterParams = contract.events.exampleEvent({
			fromBlock: 'latest',
			toBlock: 'latest',
			args: {},
			strict: false,
		})
		expect(eventFilterParams.eventName).toMatchInlineSnapshot('"exampleEvent"')
		expect(eventFilterParams.event).toMatchInlineSnapshot('undefined')
		expect(eventFilterParams.args).toMatchInlineSnapshot('{}')
		expect(eventFilterParams.toBlock).toMatchInlineSnapshot('"latest"')
		expect(eventFilterParams.fromBlock).toMatchInlineSnapshot('"latest"')
		expect(eventFilterParams.strict).toMatchInlineSnapshot('false')
		expect(eventFilterParams.abi).toMatchInlineSnapshot(`
			[
			  {
			    "inputs": [
			      {
			        "name": "data",
			        "type": "string",
			      },
			    ],
			    "name": "exampleEvent",
			    "type": "event",
			  },
			]
		`)
	})

	it('should return an empty object when the provided abi includes no events', () => {
		expect(Object.keys(contractNoEvent.events)).toHaveLength(0)
	})

	it('should return an empty object when abi is an empty array', () => {
		const events = eventsFactory({ events: [] })
		expect(Object.keys(events)).toHaveLength(0)
	})

	it('should ignore non-event entries in a mixed ABI passed directly to eventsFactory', () => {
		const events = eventsFactory({ events: dummyAbi })
		expect(Object.keys(events)).toEqual(['exampleEvent'])
	})
})

describe('eventsFactory overload grouping', () => {
	it('should group non-adjacent overloads in ABI order without absorbing the event between them', () => {
		const movedTo = {
			type: 'event',
			name: 'Moved',
			inputs: [{ name: 'to', type: 'address', indexed: true }],
		} as const
		const stopped = {
			type: 'event',
			name: 'Stopped',
			inputs: [],
		} as const
		const movedAmount = {
			type: 'event',
			name: 'Moved',
			inputs: [{ name: 'amount', type: 'uint256', indexed: false }],
		} as const

		const events = eventsFactory({ events: [movedTo, stopped, movedAmount] })
		const { Moved: movedCreator, Stopped: stoppedCreator } = events

		expect(Object.keys(events)).toEqual(['Moved', 'Stopped'])
		expect(movedCreator).toHaveProperty('abi', [movedTo, movedAmount])
		expect(movedCreator).toHaveProperty('humanReadableAbi', [
			'event Moved(address indexed to)',
			'event Moved(uint256 amount)',
		])
		expect(stoppedCreator).toHaveProperty('abi', [stopped])
		expect(stoppedCreator).toHaveProperty('humanReadableAbi', ['event Stopped()'])
	})
})

describe('eventsFactory address precedence', () => {
	type EventCreator = (params?: Record<string, unknown>) => Record<string, unknown>

	const boundAddress = '0x1111111111111111111111111111111111111111'
	const callerAddress = '0x2222222222222222222222222222222222222222'
	const moved = {
		type: 'event',
		name: 'Moved',
		inputs: [{ name: 'to', type: 'address', indexed: true }],
	} as const

	it('should override a caller-supplied address with the bound address', () => {
		const { Moved: creator } = eventsFactory({ events: [moved], address: boundAddress })
		const payload = (creator as EventCreator)({ address: callerAddress, fromBlock: 'latest' })

		expect(payload).toHaveProperty('address', boundAddress)
		expect(payload).toHaveProperty('fromBlock', 'latest')
		expect(payload).toHaveProperty('eventName', 'Moved')
		expect(payload).toHaveProperty('abi', [moved])
	})

	it('should pass through a caller-supplied address when no address is bound', () => {
		const { Moved: creator } = eventsFactory({ events: [moved] })
		const payload = (creator as EventCreator)({ address: callerAddress, fromBlock: 'latest' })

		expect(creator).not.toHaveProperty('address')
		expect(payload).toHaveProperty('address', callerAddress)
		expect(payload).toHaveProperty('fromBlock', 'latest')
		expect(payload).toHaveProperty('eventName', 'Moved')
		expect(payload).toHaveProperty('abi', [moved])
	})
})
