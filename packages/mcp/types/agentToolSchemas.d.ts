/**
 * Zod schemas for state-branching and agent cheatcode tools: impersonation, snapshots, ERC-20 deals, and bundles.
 *
 * @type {Record<string, z.ZodType>}
 *
 * @example
 * ```js
 * import { agentToolSchemas } from './agentToolSchemas.js'
 *
 * agentToolSchemas.evm_snapshot.parse({ session: crypto.randomUUID() })
 * ```
 */
export const agentToolSchemas: Record<string, z.ZodType>;
import { z } from 'zod';
//# sourceMappingURL=agentToolSchemas.d.ts.map