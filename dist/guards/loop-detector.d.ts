import type { AgentLoopConfig } from "../core/types.js";
export interface LoopDetectorOptions {
    windowSize?: number;
    maxRepeats?: number;
    hardStopAt?: number;
    maxRedundantReads?: number;
    maxTotalReadsPerFile?: number;
    defaultReadLimit?: number;
}
export interface LineRange {
    start: number;
    end: number;
}
export interface InspectedFile {
    path: string;
    range: LineRange;
}
export declare function extractInspectedFiles(command: string): InspectedFile[];
export declare function extractInspectedFilePaths(command: string): string[];
export declare function hasSignificantOverlap(candidate: LineRange, existing: LineRange): boolean;
export declare function createLoopDetector(options?: LoopDetectorOptions): {
    beforeToolCall: NonNullable<AgentLoopConfig["beforeToolCall"]>;
    afterToolCall: NonNullable<AgentLoopConfig["afterToolCall"]>;
};
//# sourceMappingURL=loop-detector.d.ts.map