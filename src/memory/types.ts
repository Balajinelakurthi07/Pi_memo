export type RecoveryEvidence = Pick<DistilledRule, "scriptSnapshot" | "fileSnapshot" | "prescription">;
export interface FailureTransition {
	recoveryPath?: string;
	evidence?: RecoveryEvidence;
	errorSignature: string; // Normalized error key (volatile paths/line numbers stripped)
	rawSnippet: string; // Short sample of the failure output
	failedTool: string; // e.g. "bash" or "edit"
	recoveryAction?: string; // The tool/command that succeeded afterward (if resolved)
	resolved: boolean;
}

export interface EpisodeEntry {
	verification?: "verified" | "failed" | "unverified";
	id: string; // e.g. "ep_1732800000000"
	timestamp: number;
	repoStack: string[]; // e.g. ["node", "typescript", "vitest"]
	taskSummary: string; // First user prompt (clipped to ~200 chars)
	outcome: "success" | "failure";
	totalTurns: number;
	transitions: FailureTransition[];
}

export interface DistilledRule {
	fileSnapshot?: Record<string, { code: string; raw: string }>;
	scriptSnapshot?: Record<string, string>;
	id: string; // e.g. "R-01"
	paths?: string[]; // Optional repository-relative globs, assigned during review
	triggerStack: string[]; // Stack tags that help rank a keyword match (e.g. ["node", "typescript"])
	triggerKeywords: string[]; // Error/task keywords (e.g. ["dist", "cannot find module"])
	diagnosis: string; // Root cause ("Why this fails")
	prescription: string; // Actionable rule ("What to do instead")
	confidence: number; // 0.0 - 1.0
	sourceEpisodeIds: string[];
}
