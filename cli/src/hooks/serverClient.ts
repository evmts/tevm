import type { MemoryClient } from '@tevm/memory-client'
import { createContext } from 'react'

/** Live client owned by the serve command and shared with its embedded actions. */
export const ServerClientContext = createContext<MemoryClient | undefined>(undefined)
