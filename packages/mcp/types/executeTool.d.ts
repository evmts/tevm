export function executeTool(name: string, input: unknown, sessions: Sessions, options?: ToolOptions): Promise<unknown>;
export type Sessions = ReturnType<typeof import("./createSessionManager.js").createSessionManager>;
export type ToolOptions = {
    allowedProjectRoots?: readonly string[];
    forkPolicy?: {
        allowPrivateForkUrls: boolean;
        allowedForkHosts?: ReadonlySet<string>;
    };
};
//# sourceMappingURL=executeTool.d.ts.map