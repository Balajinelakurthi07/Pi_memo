import type { AgentMessage } from "../core/types.js";
export interface ElisionOptions {
    keepRecentTurns?: number;
    maxLinesBeforeElide?: number;
}
export declare function elideStaleToolOutputs(messages: AgentMessage[], options?: ElisionOptions): {
    messages: AgentMessage[];
    savedChars: number;
};
//# sourceMappingURL=rule-elision.d.ts.map