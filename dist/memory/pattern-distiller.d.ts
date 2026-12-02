import type { ModelConfig, StreamFn } from "../core/types.js";
import type { DistilledRule, FailureTransition } from "./types.js";
export interface DistillerOptions {
    rootDir: string;
    fastModel: ModelConfig;
    apiKey?: string;
    streamFn: StreamFn;
    minOccurrences?: number;
}
export declare function isGenericExitString(text: string): boolean;
export declare function extractNormalizedErrorClass(tr: Pick<FailureTransition, "errorSignature" | "rawSnippet">): string | null;
export declare function buildClusterKey(repoStack: string[], tr: Pick<FailureTransition, "errorSignature" | "rawSnippet">): {
    clusterKey: string;
    errorClass: string;
} | null;
export declare function renderRulesMarkdown(rules: DistilledRule[]): string;
export declare function distillRulesFromEpisodes(options: DistillerOptions): Promise<DistilledRule[]>;
//# sourceMappingURL=pattern-distiller.d.ts.map