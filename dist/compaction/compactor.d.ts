import type { AgentLoopConfig } from "../core/types.js";
import { type HandoffOptions } from "./handoff-summary.js";
import { type ElisionOptions } from "./rule-elision.js";
export interface TwoStageCompactorOptions extends ElisionOptions, HandoffOptions {
    cooldownTurns?: number;
    stage1TriggerRatio?: number;
    highWatermarkRatio?: number;
    lowWatermarkRatio?: number;
    minReductionRatio?: number;
}
export declare function createTwoStageCompactor(options: TwoStageCompactorOptions): NonNullable<AgentLoopConfig["prepareNextTurn"]>;
//# sourceMappingURL=compactor.d.ts.map