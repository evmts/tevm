import type { Abi, Hex } from 'viem'
import { eventsFactory as runtimeEvent } from './history/3af1827637ef43d351398578e8cfbbd825dbb98d/new/event/eventFactory.js'
import { readFactory as runtimeRead } from './history/3af1827637ef43d351398578e8cfbbd825dbb98d/new/read/readFactory.js'
import { writeFactory as runtimeWrite } from './history/3af1827637ef43d351398578e8cfbbd825dbb98d/new/write/writeFactory.js'
import { evmtsContractFactory as wrapperNew } from './history/31c5f2654137c521bc0f3e66956de69a0a7a1c88/new/evmtsContractFactory.js'
import { evmtsContractFactory as wrapperOld } from './history/31c5f2654137c521bc0f3e66956de69a0a7a1c88/old/evmtsContractFactory.js'
import { eventsFactory as coreNewEvent } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/new/event/eventFactory.js'
import { readFactory as coreNewRead } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/new/read/readFactory.js'
import { writeFactory as coreNewWrite } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/new/write/writeFactory.js'
import { eventsFactory as coreOldEvent } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/old/event/eventFactory.js'
import { readFactory as coreOldRead } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/old/read/readFactory.js'
import { writeFactory as coreOldWrite } from './history/da8dec29359c168538ea68dfd4f18b306f9bce66/old/write/writeFactory.js'
import { readFactory as contractNewRead } from './history/f2d4ac43dab0c5affe994985851639438cb05911/new/read/readFactory.js'
import { writeFactory as contractNewWrite } from './history/f2d4ac43dab0c5affe994985851639438cb05911/new/write/writeFactory.js'
import { readFactory as contractOldRead } from './history/f2d4ac43dab0c5affe994985851639438cb05911/old/read/readFactory.js'
import { writeFactory as contractOldWrite } from './history/f2d4ac43dab0c5affe994985851639438cb05911/old/write/writeFactory.js'

type Fields = {
	address?: Hex | undefined
	bytecode?: Hex | undefined
	deployedBytecode?: Hex | undefined
}

export type LegacyAction = Fields & {
	abi: Abi
	code?: Hex | undefined
	to?: Hex
	functionName: string
	args?: readonly bigint[]
}
type Factory = (input: Fields & { methods: Abi }) => Record<string, ((...args: bigint[]) => LegacyAction) & Fields>

// Historical signatures differ, particularly before the optional inputs
// existed. Exercise the same runtime calls against both sides.
export const archived = {
	old: { read: coreOldRead, write: coreOldWrite, event: coreOldEvent },
	fixed: { read: coreNewRead, write: coreNewWrite, event: coreNewEvent },
	runtime: { read: runtimeRead, write: runtimeWrite, event: runtimeEvent },
} as unknown as Record<
	'old' | 'fixed' | 'runtime',
	{
		read: Factory
		write: Factory
		event: (input: Fields & { abi: Abi }) => Record<string, ((options: object) => Fields) & Fields>
	}
>

export const legacy = {
	old: { read: contractOldRead, write: contractOldWrite },
	fixed: { read: contractNewRead, write: contractNewWrite },
} as unknown as Record<'old' | 'fixed', { read: Factory; write: Factory }>

// Compile the two original wrapper bodies with the input fields they used.
// This substitute for the retired EvmtsContract declaration is type-only.
export type EvmtsContract<N, A, B, D> = {
	name: N
	humanReadableAbi: A
	bytecode: B
	deployedBytecode: D
	[key: string]: unknown
}
type Archive = (options: Fields & { name: string; humanReadableAbi: readonly string[] }) => Fields & {
	read: ReturnType<Factory>
	write: ReturnType<Factory>
	events: ReturnType<typeof archived.runtime.event>
}
export const wrapper = { old: wrapperOld as unknown as Archive, fixed: wrapperNew as unknown as Archive }
