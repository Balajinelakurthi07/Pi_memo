import { CompactionStateSchema, toProviderJsonSchema } from "../core/schemas.js";
import type { AgentMessage, AssistantMessage, ModelConfig, StreamFn } from "../core/types.js";

export interface CompactionState {
	goalAndConstraints: string[];
	modifiedFiles: { path: string; summary: string }[];
	verifiedCommands: { cmd: string; exitCode: number }[];
	ruledOutHypotheses: string[];
	activeBlockers: string[];
}

export interface HandoffOptions {
	onUsage?: (usage: AssistantMessage["usage"]) => void;
	contextBudget: number;     // e.g. 32_000 (or 2_500 in checkpoint evals)
	triggerRatio?: number;     // Default: 0.65
	keepRecentTurns?: number;  // Default: 4
	fastModel: ModelConfig;
	apiKey?: string;
	streamFn: StreamFn;
}

const COMPACTION_PREFIX = "CompactionState:\n";

export function estimateTokens(messages: AgentMessage[]): number {
	let totalChars = 0;
	for (const msg of messages) {
		if (typeof msg.content === "string") {
			totalChars += msg.content.length;
		} else {
			totalChars += JSON.stringify(msg.content).length;
		}
	}
	return Math.ceil(totalChars / 4);
}

function serializeForSummary(messages: AgentMessage[]): string {
	return messages
		.map((m) => {
			const body = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
			// Cap any single giant message inside the summarization prompt itself
			const clipped = body.length > 3000 ? `${body.slice(0, 3000)}...[truncated]` : body;
			return `[${m.role.toUpperCase()}]: ${clipped}`;
		})
		.join("\n\n");
}

function parseCompactionJson(rawText: string): CompactionState {
	const cleaned = rawText
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/i, "")
		.trim();
	const rawParsed: unknown = JSON.parse(cleaned);
	const result = CompactionStateSchema.safeParse(rawParsed);
	if (!result.success) {
		const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		console.error(`[CompactionStateSchema validation failed] ${issues}`);
		throw new Error(`CompactionStateSchema validation failed: ${issues}`);
	}
	return result.data;
}

export async function runStructuredHandoff(
	messages: AgentMessage[],
	options: HandoffOptions,
): Promise<{ messages: AgentMessage[]; state?: CompactionState }> {
	const triggerRatio = options.triggerRatio ?? 0.65;
	const keepRecentTurns = options.keepRecentTurns ?? 4;

	if (estimateTokens(messages) <= options.contextBudget * triggerRatio) {
		return { messages };
	}

	// 1. Find turn-aligned cutoffIndex so `recentWindow` keeps complete assistant+toolResult turns
	let cutoffIndex = 0;
	let assistantTurnsSeen = 0;
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "assistant") {
			assistantTurnsSeen++;
			if (assistantTurnsSeen === keepRecentTurns) {
				cutoffIndex = i;
				break;
			}
		}
	}

	// Nothing old enough to compact
	if (cutoffIndex <= 1) {
		return { messages };
	}

	// Separate any prior CompactionState message from the new older messages to merge
	const olderSlice = messages.slice(0, cutoffIndex);
	const recentWindow = messages.slice(cutoffIndex);

	const priorCompaction = olderSlice.find(
		(m) => m.role === "user" && typeof m.content === "string" && m.content.startsWith(COMPACTION_PREFIX),
	);
	const turnsToSummarize = olderSlice.filter((m) => m !== priorCompaction);

	if (turnsToSummarize.length === 0) {
		return { messages };
	}

	// 2. Ask `fastModel` to merge `priorCompaction` + `turnsToSummarize` into strict JSON
	const systemPrompt =
		"You are a coding-agent state compressor. Output ONLY valid JSON matching this exact schema:\n" +
		`{"goalAndConstraints":string[],"modifiedFiles":[{"path":string,"summary":string}],"verifiedCommands":[{"cmd":string,"exitCode":number}],"ruledOutHypotheses":string[],"activeBlockers":string[]}`;

	const transcriptText = serializeForSummary(turnsToSummarize);
	const priorSection = priorCompaction
		? `Previous compacted state to merge and preserve:\n${String(priorCompaction.content)}\n\n`
		: "";

	const summarizerPrompt: AgentMessage = {
		role: "user",
		content:
			`${priorSection}` +
			`New turns to fold into the compacted state:\n${transcriptText}\n\n` +
			`Preserve every exact file path, verified command exit code, and ruled-out hypothesis. Return ONLY JSON.`,
		timestamp: Date.now(),
	};

	try {
		const stream = await options.streamFn(
			options.fastModel,
			{ systemPrompt, messages: [summarizerPrompt] },
			{
				apiKey: options.apiKey,
				responseSchema: toProviderJsonSchema(CompactionStateSchema),
				temperature: 0,
			},
		);
		const assistantReply: AssistantMessage = await stream.result();
		if (assistantReply.usage) options.onUsage?.(assistantReply.usage);
		const rawReplyText = assistantReply.content
			.filter((b) => b.type === "text")
			.map((b) => b.text)
			.join("");

		const compactionState = parseCompactionJson(rawReplyText);

		// 3. Replace all older turns with one compact state message + verbatim recent turns
		const compactionMsg: AgentMessage = {
			role: "user",
			content: `${COMPACTION_PREFIX}${JSON.stringify(compactionState, null, 2)}`,
			timestamp: Date.now(),
		};

		return {
			messages: [compactionMsg, ...recentWindow],
			state: compactionState,
		};
	} catch (err) {
		console.error("[Compaction] Structured handoff failed:", err instanceof Error ? err.message : err);
		// Fail-safe: if summarizer network/JSON/schema fails, never crash the agent run
		return { messages };
	}
}