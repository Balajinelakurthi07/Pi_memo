export interface FailureTransition {
    errorSignature: string;
    rawSnippet: string;
    failedTool: string;
    recoveryAction?: string;
    resolved: boolean;
}
export interface EpisodeEntry {
    id: string;
    timestamp: number;
    repoStack: string[];
    taskSummary: string;
    outcome: "success" | "failure";
    totalTurns: number;
    transitions: FailureTransition[];
}
export interface DistilledRule {
    id: string;
    triggerStack: string[];
    triggerKeywords: string[];
    diagnosis: string;
    prescription: string;
    confidence: number;
    sourceEpisodeIds: string[];
}
//# sourceMappingURL=types.d.ts.map