export function reconcileCase(replayCase: import("./loadTransactionCase.js").ReplayCase, signal?: AbortSignal): Promise<ReconciledRun>;
export type ReconciledRun = {
    engine: Awaited<ReturnType<typeof openReplayEngine>>;
    hardfork: string;
    frame: import("./types.js").CallFrame;
    outcome: import("./types.js").ReplayOutcome;
    match: ReturnType<typeof compareWithReceipt>;
    earlierReplayed: number;
    incomplete?: boolean;
};
import { openReplayEngine } from './openReplayEngine.js';
import { compareWithReceipt } from './compareWithReceipt.js';
//# sourceMappingURL=reconcileCase.d.ts.map