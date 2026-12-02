import { z } from "zod";
const GENERIC_TRIGGER_PATTERNS = [
    /^exit\s*code\s*:?\s*\d*$/i,
    /^command\s+failed$/i,
    /^error$/i,
    /^failed$/i,
];
export function isGenericTriggerKeyword(keyword) {
    const trimmed = keyword.trim();
    if (!trimmed)
        return true;
    return GENERIC_TRIGGER_PATTERNS.some((pattern) => pattern.test(trimmed));
}
export const DistilledRuleSchema = z.object({
    diagnosis: z.string().min(1),
    prescription: z.string().min(1),
    triggerKeywords: z
        .array(z
        .string()
        .min(1)
        .refine((kw) => !isGenericTriggerKeyword(kw), {
        message: "Generic trigger keyword (e.g. 'Exit code: 1', 'Command failed') is forbidden",
    }))
        .min(2)
        .max(6),
    confidence: z.number().min(0).max(1),
});
export const CompactionStateSchema = z.object({
    goalAndConstraints: z.array(z.string()),
    modifiedFiles: z.array(z.object({
        path: z.string(),
        summary: z.string(),
    })),
    verifiedCommands: z.array(z.object({
        cmd: z.string(),
        exitCode: z.number(),
    })),
    ruledOutHypotheses: z.array(z.string()),
    activeBlockers: z.array(z.string()),
});
export function toProviderJsonSchema(schema) {
    return z.toJSONSchema(schema);
}
//# sourceMappingURL=schemas.js.map