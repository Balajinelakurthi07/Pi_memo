import type { AgentLoopConfig } from "../core/types.js";
import type { Sandbox } from "../sandbox/types.js";
export interface VerificationGateOptions {
    rootDir: string;
    sandbox?: Sandbox;
    command?: string;
    maxRetries?: number;
    timeoutMs?: number;
    onOutcome?: (passed: boolean) => void;
}
export declare function createVerificationGate(options: VerificationGateOptions): NonNullable<AgentLoopConfig["finishTurn"]>;
//# sourceMappingURL=verification-gate.d.ts.map