/**
 * Highest gas limit a replay accepts. A run blocks its thread and cannot be interrupted, so a hostile file must not be
 * able to ask for an endless one. Transaction limits on public EVM chains are far lower.
 */
export const MAX_REPLAY_GAS: 1000000000n;
//# sourceMappingURL=maxReplayGas.d.ts.map