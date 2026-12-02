import { z } from "zod";
export declare function isGenericTriggerKeyword(keyword: string): boolean;
export declare const DistilledRuleSchema: z.ZodObject<{
    diagnosis: z.ZodString;
    prescription: z.ZodString;
    triggerKeywords: z.ZodArray<z.ZodString>;
    confidence: z.ZodNumber;
}, z.core.$strip>;
export type DistilledRuleOutput = z.infer<typeof DistilledRuleSchema>;
export declare const CompactionStateSchema: z.ZodObject<{
    goalAndConstraints: z.ZodArray<z.ZodString>;
    modifiedFiles: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        summary: z.ZodString;
    }, z.core.$strip>>;
    verifiedCommands: z.ZodArray<z.ZodObject<{
        cmd: z.ZodString;
        exitCode: z.ZodNumber;
    }, z.core.$strip>>;
    ruledOutHypotheses: z.ZodArray<z.ZodString>;
    activeBlockers: z.ZodArray<z.ZodString>;
}, z.core.$strip>;
export type CompactionStateOutput = z.infer<typeof CompactionStateSchema>;
export declare function toProviderJsonSchema(schema: z.ZodType): Record<string, unknown>;
//# sourceMappingURL=schemas.d.ts.map