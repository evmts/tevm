export function replayText(text: string): Promise<Record<string, unknown>>;
export namespace replayTools {
    function evm_explain_revert(args: any, sessions: any, context: ReplayContext): Promise<any>;
    function evm_export_replay(args: {
        replayId: string;
        path: string;
        format: "json" | "html";
        overwrite: boolean;
    }, _sessions: unknown, context: ReplayContext): Promise<{
        path: string;
        format: "json" | "html";
        bytes: number;
        digest: string;
        run: string;
        contains: string;
    }>;
    function evm_run_replay(args: {
        path: string;
    }, _sessions: unknown, context: ReplayContext): Promise<Record<string, unknown>>;
}
export type ReplayContext = {
    allowedProjectRoots?: readonly string[];
    forkPolicy?: {
        allowPrivateForkUrls: boolean;
        allowedForkHosts?: ReadonlySet<string>;
    };
    replays: ReturnType<typeof import("./createReplayStore.js").createReplayStore>;
};
//# sourceMappingURL=replayTools.d.ts.map