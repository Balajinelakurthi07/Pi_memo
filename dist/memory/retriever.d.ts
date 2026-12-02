import type { AgentLoopConfig } from "../core/types.js";
import type { DistilledRule } from "./types.js";
export interface RetrieverOptions {
    rootDir: string;
    repoStack: string[];
    taskPrompt: string;
    topK?: number;
}
export declare function parseRulesMarkdown(markdown: string): DistilledRule[];
export declare function selectTopRules(rules: DistilledRule[], repoStack: string[], taskPrompt: string, topK?: number): DistilledRule[];
export declare function selectReactiveRules(rules: DistilledRule[], stderrText: string, alreadyInjectedIds: ReadonlySet<string>, topK?: number): DistilledRule[];
export declare function createRuleRetriever(options: RetrieverOptions): NonNullable<AgentLoopConfig["prepareRequest"]>;
//# sourceMappingURL=retriever.d.ts.map