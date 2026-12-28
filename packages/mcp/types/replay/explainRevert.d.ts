export function explainRevert(replayCase: import("./loadTransactionCase.js").ReplayCase, options?: ExplainOptions): Promise<{
    explanation: Record<string, unknown>;
    bundle: import("./types.js").ReplayBundle;
}>;
export type ExplainOptions = {
    abi?: import("viem").Abi;
    lookupAbi?: (chainId: number, address: import("viem").Address) => ReturnType<typeof fetchVerifiedAbi>;
    signal?: AbortSignal;
};
import { fetchVerifiedAbi } from './fetchVerifiedAbi.js';
//# sourceMappingURL=explainRevert.d.ts.map