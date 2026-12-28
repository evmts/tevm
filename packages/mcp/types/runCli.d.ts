export function runCli(args: string[], host?: CliHost): Promise<number | undefined>;
export type CliHost = {
    out: (text: string) => void;
    env: Record<string, string | undefined>;
};
//# sourceMappingURL=runCli.d.ts.map