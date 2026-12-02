import type { AgentLoopConfig } from "../core/types.js";
import type { EpisodeEntry } from "./types.js";
export interface EpisodeStoreOptions {
    rootDir: string;
    taskPrompt: string;
}
export declare function normalizeErrorSignature(rawError: string): string;
export declare function createEpisodeRecorder(options: EpisodeStoreOptions): {
    afterToolCall: NonNullable<AgentLoopConfig["afterToolCall"]>;
    finalize: (outcome: "success" | "failure", totalTurns: number) => Promise<EpisodeEntry>;
};
//# sourceMappingURL=episode-store.d.ts.map