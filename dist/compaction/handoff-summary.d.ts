import type { AgentMessage, ModelConfig, StreamFn } from "../core/types.js";
export interface CompactionState {
    goalAndConstraints: string[];
    modifiedFiles: {
        path: string;
        summary: string;
    }[];
    verifiedCommands: {
        cmd: string;
        exitCode: number;
    }[];
    ruledOutHypotheses: string[];
    activeBlockers: string[];
}
export interface HandoffOptions {
    contextBudget: number;
    triggerRatio?: number;
    keepRecentTurns?: number;
    fastModel: ModelConfig;
    apiKey?: string;
    streamFn: StreamFn;
}
export declare function estimateTokens(messages: AgentMessage[]): number;
export declare function runStructuredHandoff(messages: AgentMessage[], options: HandoffOptions): Promise<{
    messages: AgentMessage[];
    state?: CompactionState;
}>;
//# sourceMappingURL=handoff-summary.d.ts.map