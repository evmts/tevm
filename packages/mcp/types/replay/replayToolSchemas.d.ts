export namespace replayToolSchemas {
    let evm_explain_revert: z.ZodObject<{
        url: z.ZodOptional<z.ZodURL>;
        transactionHash: z.ZodOptional<z.ZodString>;
        session: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodString>;
        to: z.ZodOptional<z.ZodString>;
        data: z.ZodOptional<z.ZodString>;
        signature: z.ZodOptional<z.ZodString>;
        args: z.ZodDefault<z.ZodArray<z.ZodUnknown>>;
        value: z.ZodOptional<z.ZodString>;
        gasLimit: z.ZodOptional<z.ZodString>;
        blockNumber: z.ZodOptional<z.ZodString>;
        abi: z.ZodOptional<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;
        abiLookup: z.ZodDefault<z.ZodEnum<{
            sourcify: "sourcify";
            none: "none";
        }>>;
        hardfork: z.ZodOptional<z.ZodEnum<{
            berlin: "berlin";
            london: "london";
            paris: "paris";
            shanghai: "shanghai";
            cancun: "cancun";
            prague: "prague";
            osaka: "osaka";
            amsterdam: "amsterdam";
        }>>;
    }, z.core.$strict>;
    let evm_export_replay: z.ZodObject<{
        replayId: z.ZodString;
        path: z.ZodString;
        format: z.ZodDefault<z.ZodEnum<{
            json: "json";
            html: "html";
        }>>;
        overwrite: z.ZodDefault<z.ZodBoolean>;
    }, z.core.$strict>;
    let evm_run_replay: z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strict>;
}
import { z } from 'zod';
//# sourceMappingURL=replayToolSchemas.d.ts.map