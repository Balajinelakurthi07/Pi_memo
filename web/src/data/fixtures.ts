export type TraceEventKind =
  | "turn_start"
  | "rule_injected"
  | "tool_call"
  | "tool_result"
  | "compaction"
  | "loop_block"
  | "assistant_text"
  | "note";

export interface TraceEvent {
  id: string;
  turn: number;
  kind: TraceEventKind;
  title: string;
  detail?: string;
  toolName?: string;
  isError?: boolean;
  durationMs?: number;
  output?: string;
  tokensBefore?: number;
  tokensAfter?: number;
  ruleIds?: string[];
}

export interface SessionFixture {
 verification?:"verified"|"unverified"|"failed";
  id: string;
  title: string;
  prompt: string;
  provider: string;
  model: string;
  mode: "baseline" | "guards" | "compaction" | "full";
  sandbox: "local" | "docker" | "unknown";
  outcome: "SUCCESS" | "PASS" | "FAIL" | "MAX_TURNS";
  turns: number;
  totalTokens: number;
  compactions: number;
  loopBlocks: number;
  rulesApplied: number;
  timestamp: string;
  events: TraceEvent[];
}
