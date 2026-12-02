import type { AgentMessage } from "../core/types.js";
export interface SessionMeta {
    id: string;
    timestamp: number;
    prompt: string;
    provider: string;
    model: string;
    mode: string;
    sandbox?: string;
    outcome: "success" | "failure" | "max_turns_reached";
    turns: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens: number;
    loopBlocks?: number;
    verificationRetries?: number;
    rulesInjected?: number;
    compactionEvents?: number;
    toolCalls?: number;
    durationMs?: number;
}
export interface SessionExtraEvent {
    type: "compaction_event" | "rule_injection" | "tool_call";
    timestamp: number;
    [key: string]: unknown;
}
export declare function saveSessionTranscript(rootDir: string, meta: Omit<SessionMeta, "id" | "timestamp">, messages: AgentMessage[], extraEvents?: SessionExtraEvent[]): Promise<string>;
export declare function readMemorySummary(rootDir: string): Promise<{
    rulesMarkdown: string;
    episodeCount: number;
}>;
export declare function readSessionHistory(rootDir: string, limit?: number): Promise<SessionMeta[]>;
//# sourceMappingURL=session-store.d.ts.map