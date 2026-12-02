import type { AgentMessage, StreamFn } from "./types.js";
import { type Sandbox } from "../sandbox/index.js";
export type HarnessMode = "baseline" | "guards" | "compaction" | "full";
export type HarnessProvider = "ollama" | "openai-compat" | "google" | "anthropic" | (string & {});
export type HarnessSandboxKind = "local" | "docker";
export interface HarnessConfig {
    mode: HarnessMode;
    provider: HarnessProvider;
    model: string;
    sandbox?: HarnessSandboxKind;
    dockerImage?: string;
    rootDir: string;
    contextBudget?: number;
    verifyCmd?: string;
    rpm?: number;
    maxTurns?: number;
    maxVerificationRetries?: number;
    memoRootDir?: string;
    freezeMemory?: boolean;
    repoStack?: string[];
    apiKey?: string;
    streamFn?: StreamFn;
    compactorStreamFn?: StreamFn;
    saveSession?: boolean;
    systemPrompt?: string;
}
export interface HarnessRunResult {
    outcome: "success" | "failure" | "max_turns_reached";
    turns: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    loopBlocks: number;
    verificationRetries: number;
    rulesInjected: number;
    compactionEvents: number;
    toolCalls: number;
    durationMs: number;
    messages: AgentMessage[];
    sessionPath?: string;
}
export declare function detectRepoStack(rootDir: string): Promise<string[]>;
export declare function getDefaultContextBudget(provider: string): number;
export declare function createHarness(config: HarnessConfig): {
    readonly sandbox: Sandbox;
    run: (promptText: string, signal?: AbortSignal) => Promise<HarnessRunResult>;
};
//# sourceMappingURL=harness.d.ts.map