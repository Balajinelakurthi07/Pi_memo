import type { AgentContext, AgentEventSink, AgentLoopConfig, AssistantMessage, ToolResultMessage } from "./types.js";
export interface ExecutedToolBatch {
    messages: ToolResultMessage[];
    terminate: boolean;
}
export declare function executeToolCalls(context: AgentContext, assistantMessage: AssistantMessage, config: AgentLoopConfig, signal: AbortSignal | undefined, emit: AgentEventSink): Promise<ExecutedToolBatch>;
//# sourceMappingURL=tool-runner.d.ts.map