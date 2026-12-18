export function createTsUpOptions({ entry, outDir, target, format, ...rest }?: Omit<import("tsup").Options, "target"> & {
    entry?: Array<string>;
    outDir?: string;
    target?: import("./targets.js").Target;
    format?: Array<"cjs" | "esm">;
}): import("tsup").Options;
//# sourceMappingURL=createTsupOptions.d.ts.map