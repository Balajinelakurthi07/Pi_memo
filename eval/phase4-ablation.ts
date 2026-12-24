import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createTwoStageCompactor } from "../src/compaction/compactor.js";
import { runStructuredHandoff } from "../src/compaction/handoff-summary.js";
import { agentLoop } from "../src/core/agent-loop.js";
import { createMockStreamFn, defaultConvertToLlm } from "../src/core/llm-boundary.js";
import type { AgentContext, AgentLoopConfig, AgentMessage, AssistantMessage, UserMessage } from "../src/core/types.js";
import { createLoopDetector } from "../src/guards/loop-detector.js";
import { createVerificationGate } from "../src/guards/verification-gate.js";
import { createEpisodeRecorder } from "../src/memory/episode-store.js";
import { distillRulesFromEpisodes } from "../src/memory/pattern-distiller.js";
import { createRuleRetriever } from "../src/memory/retriever.js";
import { createBashTool, createEditTool, createReadTool, createWriteTool } from "../src/tools/index.js";

type AblationMode = "baseline" | "guards" | "guards+compaction" | "full";

interface RunMetrics {
	passed: boolean;
	turns: number;
	totalTokens: number;
	loopBlocks: number;
	verificationRetries: number;
	rulesInjected: number;
}

function mockAssistant(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "toolUse",
	tokens = 120,
): AssistantMessage {
	return {
		role: "assistant",
		provider: "mock",
		model: "mock-model",
		content,
		stopReason,
		usage: { input: Math.floor(tokens * 0.7), output: Math.ceil(tokens * 0.3), totalTokens: tokens },
		timestamp: Date.now(),
	};
}

async function runScenario(
	mode: AblationMode,
	workspaceDir: string,
	promptText: string,
	scriptedTurns: AssistantMessage[],
	options: {
		verifyCmd?: string;
		contextBudget?: number;
		handoffSummaryJson?: string;
	} = {},
): Promise<RunMetrics> {
	const context: AgentContext = {
		systemPrompt: "You are a coding agent.",
		messages: [],
		tools: [
			createReadTool(workspaceDir),
			createWriteTool(workspaceDir),
			createEditTool(workspaceDir),
			createBashTool(workspaceDir),
		],
	};

	const metrics: RunMetrics = {
		passed: false,
		turns: 0,
		totalTokens: 0,
		loopBlocks: 0,
		verificationRetries: 0,
		rulesInjected: 0,
	};

	const useGuards = mode !== "baseline";
	const useCompaction = mode === "guards+compaction" || mode === "full";
	const useMemory = mode === "full";

	const loopDetector = createLoopDetector({ windowSize: 6, maxRepeats: 2, hardStopAt: 4 });
	const verifyGate = createVerificationGate({
		rootDir: workspaceDir,
		command: options.verifyCmd,
		maxRetries: 2,
	});

	const summarizerJson =
		options.handoffSummaryJson ??
		JSON.stringify({
			goalAndConstraints: ["Fix workspace bug and pass tests"],
			modifiedFiles: [{ path: "math.ts", summary: "Fixed arithmetic operators" }],
			verifiedCommands: [{ cmd: "node math.test.mjs", exitCode: 0 }],
			ruledOutHypotheses: ["Test runner path was not the issue"],
			activeBlockers: [],
		});

	const compactor = createTwoStageCompactor({
		contextBudget: options.contextBudget ?? 32_000,
		keepRecentTurns: 2,
		maxLinesBeforeElide: 20,
		fastModel: { provider: "mock", id: "mock-fast" },
		streamFn: createMockStreamFn([mockAssistant([{ type: "text", text: summarizerJson }], "stop", 50)]),
	});

	const episodeRecorder = createEpisodeRecorder({ rootDir: workspaceDir, taskPrompt: promptText });
	const ruleRetriever = createRuleRetriever({
		rootDir: workspaceDir,
		repoStack: ["node"],
		taskPrompt: promptText,
		topK: 3,
	});

	let countedRules = false;
	const config: AgentLoopConfig = {
		model: { provider: "mock", id: "mock-model" },
		convertToLlm: defaultConvertToLlm,
		beforeToolCall: useGuards
			? async (input, signal) => {
					const res = await loopDetector.beforeToolCall(input, signal);
					if (res?.block) metrics.loopBlocks++;
					return res;
				}
			: undefined,
		afterToolCall:
			useGuards || useMemory
				? async (input, signal) => {
						if (useGuards) await loopDetector.afterToolCall(input, signal);
						if (useMemory) await episodeRecorder.afterToolCall(input, signal);
						return undefined;
					}
				: undefined,
		prepareRequest: useMemory
			? async (req, signal) => {
					const updated = await ruleRetriever(req, signal);
					if (!countedRules && updated?.context?.systemPrompt) {
						const matches = updated.context.systemPrompt.match(/^- \[R-/gm);
						if (matches) metrics.rulesInjected = matches.length;
						countedRules = true;
					}
					return updated;
				}
			: undefined,
		prepareNextTurn: useCompaction ? compactor : undefined,
		finishTurn: useGuards
			? async (lastTurn, signal) => {
					const res = await verifyGate(lastTurn, signal);
					if (res?.action === "continue") metrics.verificationRetries++;
					return res;
				}
			: undefined,
	};

	const streamFn = createMockStreamFn(scriptedTurns);
	const userMsg: UserMessage = { role: "user", content: promptText, timestamp: Date.now() };
	const stream = agentLoop([userMsg], context, config, undefined, streamFn);

	for await (const ev of stream) {
		if (ev.type === "turn_start") metrics.turns++;
		if (ev.type === "message_end" && ev.message.role === "assistant") {
			metrics.totalTokens += ev.message.usage?.totalTokens ?? 0;
		}
	}
	await stream.result();

	if (useMemory) {
		await episodeRecorder.finalize("success", metrics.turns);
	}

	return metrics;
}

// Scenario 1: Premature exit + repeated failing bash command without edit
async function runTask1(mode: AblationMode): Promise<RunMetrics> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "p4-t1-"));
	try {
		await fs.writeFile(
			path.join(dir, "math.ts"),
			"export function add(a: number, b: number) { return a - b; }\n",
		);
		await fs.writeFile(
			path.join(dir, "math.test.mjs"),
			'import assert from "node:assert/strict";\nimport { add } from "./math.ts";\nassert.strictEqual(add(2, 3), 5);\n',
		);

		const scripted: AssistantMessage[] = [
			// Repeats identical failing command 3 times before editing
			mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node math.test.mjs" } }]),
			mockAssistant([{ type: "toolCall", id: "2", name: "bash", arguments: { command: "node math.test.mjs" } }]),
			mockAssistant([{ type: "toolCall", id: "3", name: "bash", arguments: { command: "node math.test.mjs" } }]),
			// Attempts premature stop before fixing math.ts
			mockAssistant([{ type: "text", text: "Looks good!" }], "stop"),
			// Only reached if VerificationGate intercepts the premature stop!
			mockAssistant([
				{
					type: "toolCall",
					id: "4",
					name: "edit",
					arguments: { path: "math.ts", oldText: "a - b", newText: "a + b" },
				},
			]),
			mockAssistant([{ type: "text", text: "Fixed and verified." }], "stop"),
		];

		const metrics = await runScenario(mode, dir, "Fix add in math.ts", scripted, {
			verifyCmd: "node math.test.mjs",
		});

		const finalCode = await fs.readFile(path.join(dir, "math.ts"), "utf-8");
		metrics.passed = finalCode.includes("a + b");
		return metrics;
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

// Scenario 2: Verbose log elision + stale read cleanup
async function runTask2(mode: AblationMode): Promise<RunMetrics> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "p4-t2-"));
	try {
		await fs.writeFile(
			path.join(dir, "app.ts"),
			`export const v = 1;\n${"// padding line\n".repeat(40)}`,
		);
		const verboseCmd = "node -e 'for(let i=0;i<35;i++) console.log(\"log line \"+i); console.log(\"Error: E_SYNTAX\");'";

		const scripted: AssistantMessage[] = [
			mockAssistant([{ type: "toolCall", id: "1", name: "read", arguments: { path: "app.ts" } }], "toolUse", 400),
			mockAssistant([{ type: "toolCall", id: "2", name: "bash", arguments: { command: verboseCmd } }], "toolUse", 600),
			mockAssistant(
				[{ type: "toolCall", id: "3", name: "edit", arguments: { path: "app.ts", oldText: "v = 1", newText: "v = 2" } }],
				"toolUse",
				200,
			),
			mockAssistant([{ type: "toolCall", id: "4", name: "read", arguments: { path: "app.ts" } }], "toolUse", 200),
			mockAssistant([{ type: "text", text: "Updated app.ts" }], "stop", 100),
		];

		const metrics = await runScenario(mode, dir, "Update app.ts", scripted, { contextBudget: 1500 });
		const finalCode = await fs.readFile(path.join(dir, "app.ts"), "utf-8");
		metrics.passed = finalCode.includes("v = 2");
		return metrics;
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

// Scenario 3: Cross-episode rule distillation & retrieval
async function runTask3(mode: AblationMode): Promise<RunMetrics> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "p4-t3-"));
	try {
		await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "p4-t3", scripts: { build: "tsc" } }));
		await fs.writeFile(path.join(dir, "index.ts"), "export const ok = true;\n");

		// Seed 2 prior episodes and distill a rule
		const ep1 = createEpisodeRecorder({ rootDir: dir, taskPrompt: "Run build" });
		await ep1.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "a", name: "bash", arguments: { command: "node dist/index.js" } },
			args: { command: "node dist/index.js" },
			result: { content: [{ type: "text", text: "Error: Cannot find module '/tmp/a/dist/index.js'" }], details: undefined },
			isError: true,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep1.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "b", name: "bash", arguments: { command: "npm run build" } },
			args: { command: "npm run build" },
			result: { content: [{ type: "text", text: "Built" }], details: undefined },
			isError: false,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep1.finalize("success", 2);

		const ep2 = createEpisodeRecorder({ rootDir: dir, taskPrompt: "Run dist" });
		await ep2.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "c", name: "bash", arguments: { command: "node dist/index.js" } },
			args: { command: "node dist/index.js" },
			result: { content: [{ type: "text", text: "Error: Cannot find module '/tmp/b/dist/index.js'" }], details: undefined },
			isError: true,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep2.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "d", name: "bash", arguments: { command: "npm run build" } },
			args: { command: "npm run build" },
			result: { content: [{ type: "text", text: "Built" }], details: undefined },
			isError: false,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep2.finalize("success", 2);

		const distillerReply = JSON.stringify({
			diagnosis: "dist/ must be built before running node dist/index.js",
			prescription: "Run npm run build before executing dist/index.js",
			triggerKeywords: ["dist", "build"],
			confidence: 0.9,
		});
		await distillRulesFromEpisodes({
			rootDir: dir,
			fastModel: { provider: "mock", id: "mock-fast" },
			streamFn: createMockStreamFn([mockAssistant([{ type: "text", text: distillerReply }], "stop")]),
			minOccurrences: 2,
		});

		const scripted = [mockAssistant([{ type: "text", text: "Built and verified" }], "stop", 100)];
		const metrics = await runScenario(mode, dir, "Build and run dist output", scripted);
		metrics.passed = mode === "full" ? metrics.rulesInjected >= 1 : true;
		return metrics;
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

// Forced-compaction checkpoints at 25%, 50%, 75%
async function verifyForcedCompactionCheckpoints(): Promise<void> {
	const summaryJson = JSON.stringify({
		goalAndConstraints: ["Keep modified files and hypotheses intact"],
		modifiedFiles: [{ path: "src/math.ts", summary: "Fixed add()" }],
		verifiedCommands: [{ cmd: "node math.test.mjs", exitCode: 0 }],
		ruledOutHypotheses: ["Not a tsconfig issue"],
		activeBlockers: [],
	});

	const baseMessages: AgentMessage[] = [
		{ role: "user", content: "Fix math.ts", timestamp: 1 },
		mockAssistant([{ type: "toolCall", id: "1", name: "read", arguments: { path: "src/math.ts" } }]),
		{
			role: "toolResult",
			toolCallId: "1",
			toolName: "read",
			content: [{ type: "text", text: "x".repeat(1200) }],
			isError: false,
			timestamp: 2,
		},
		mockAssistant([{ type: "toolCall", id: "2", name: "edit", arguments: { path: "src/math.ts", oldText: "-", newText: "+" } }]),
		{
			role: "toolResult",
			toolCallId: "2",
			toolName: "edit",
			content: [{ type: "text", text: "ok" }],
			isError: false,
			timestamp: 3,
		},
		mockAssistant([{ type: "text", text: "Done" }], "stop"),
	];

	for (const checkpoint of [0.25, 0.5, 0.75]) {
		const res = await runStructuredHandoff(baseMessages, {
			contextBudget: Math.floor(800 * checkpoint),
			triggerRatio: 0.5,
			keepRecentTurns: 1,
			fastModel: { provider: "mock", id: "mock-fast" },
			streamFn: createMockStreamFn([mockAssistant([{ type: "text", text: summaryJson }], "stop")]),
		});
		assert.ok(res.state, `Checkpoint ${checkpoint * 100}% should trigger compaction`);
		assert.equal(res.state.modifiedFiles[0]?.path, "src/math.ts");
		assert.ok(res.state.ruledOutHypotheses.includes("Not a tsconfig issue"));
	}
}

async function main() {
	const modes: AblationMode[] = ["baseline", "guards", "guards+compaction", "full"];
	const rows: Array<{
		mode: AblationMode;
		passRate: string;
		avgTurns: string;
		totalTokens: number;
		loopBlocks: number;
		verificationRetries: number;
		rulesInjected: number;
	}> = [];

	for (const mode of modes) {
		const runs = [await runTask1(mode), await runTask2(mode), await runTask3(mode)];
		const passedCount = runs.filter((r) => r.passed).length;
		const totalTurns = runs.reduce((acc, r) => acc + r.turns, 0);
		const totalTokens = runs.reduce((acc, r) => acc + r.totalTokens, 0);
		const loopBlocks = runs.reduce((acc, r) => acc + r.loopBlocks, 0);
		const verificationRetries = runs.reduce((acc, r) => acc + r.verificationRetries, 0);
		const rulesInjected = runs.reduce((acc, r) => acc + r.rulesInjected, 0);

		rows.push({
			mode,
			passRate: `${Math.round((passedCount / runs.length) * 100)}%`,
			avgTurns: (totalTurns / runs.length).toFixed(1),
			totalTokens,
			loopBlocks,
			verificationRetries,
			rulesInjected,
		});
	}

	await verifyForcedCompactionCheckpoints();

	console.log("| Mode | Pass Rate | Avg Turns | Total Tokens | Loop Blocks | Verification Retries | Rules Injected |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const r of rows) {
		console.log(
			`| ${r.mode} | ${r.passRate} | ${r.avgTurns} | ${r.totalTokens} | ${r.loopBlocks} | ${r.verificationRetries} | ${r.rulesInjected} |`,
		);
	}

	const baselineRow = rows.find((r) => r.mode === "baseline")!;
	const fullRow = rows.find((r) => r.mode === "full")!;
	assert.equal(baselineRow.passRate, "67%", "Baseline should fail Task 1 premature exit");
	assert.equal(fullRow.passRate, "100%", "Full Pi-Memo mode should pass all tasks");
	assert.ok(fullRow.loopBlocks >= 1, "Full mode should block repeated identical bash call");
	assert.ok(fullRow.verificationRetries >= 1, "Full mode should catch premature exit");
	assert.ok(fullRow.rulesInjected >= 1, "Full mode should inject distilled rule");

	console.log("\nAll Phase 4 ablation and forced-compaction checks passed!");
}

await main();
