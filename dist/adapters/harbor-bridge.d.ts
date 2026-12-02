import type { AgentContext } from '../core/types.js';
/**
 * Save a snapshot of the agent's context (messages, memory) to .pi-memo/snapshot.json
 */
export declare function saveSnapshot(context: AgentContext, workspaceDir: string): Promise<void>;
/**
 * Load a previously saved snapshot. Returns null if none exists.
 */
export declare function loadSnapshot(workspaceDir: string): Promise<AgentContext | null>;
//# sourceMappingURL=harbor-bridge.d.ts.map