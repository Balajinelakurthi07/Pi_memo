import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createTwoStageCompactor } from "../src/compaction/compactor.js";
import { elideStaleToolOutputs } from "../src/compaction/rule-elision.js";
import { agentLoop } from "../src/core/agent-loop.js";
import { createMockStreamFn, defaultConvertToLlm } from "../src/core/llm-boundary.js";
import type { AgentMessage, AssistantMessage } from "../src/core/types.js";
import { createLoopDetector } from "../src/guards/loop-detector.js";
import { createVerificationGate } from "../src/guards/verification-gate.js";
import { createBashTool } from "../src/tools/bash.js"
import { createEditTool } from "../src/tools/edit.js";
import { createReadTool } from "../src/tools/read.js";
import { createWriteTool } from "../src/tools/write.js";

function mockAssistant(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "toolUse",
): AssistantMessage {
	return {
		role: "assistant",
		provider: "mock",
		model: "mock-model",
		content,
		stopReason,
		usage: { input: 10, output: 10, totalTokens: 20 },
		timestamp: Date.now(),
	};
}

// ---------------------------------------------------------------------------
// TEST 1: Loop Detector blocks identical repeat calls without file edits
// ---------------------------------------------------------------------------
async function testLoopDetector() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-loop-"));
	try {
		await fs.writeFile(path.join(tmpDir, "note.txt"), "before\n", "utf-8");
		const detector = createLoopDetector({ windowSize: 6, maxRepeats: 2 });
		const turns: AssistantMessage[] = [
			mockAssistant([{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "echo fail && exit 1" } }]),
			mockAssistant([{ type: "toolCall", id: "c2", name: "bash", arguments: { command: "echo fail && exit 1" } }]),
			// 3rd identical call -> must be blocked by beforeToolCall before bash runs!
			mockAssistant([{ type: "toolCall", id: "c3", name: "bash", arguments: { command: "echo fail && exit 1" } }]),
			// Successful file edit must reset the loop detector window
			mockAssistant([
				{
					type: "toolCall",
					id: "e1",
					name: "edit",
					arguments: { path: "note.txt", oldText: "before", newText: "after" },
				},
			]),
			// Identical bash call after edit -> allowed (not blocked)
			mockAssistant([{ type: "toolCall", id: "c4", name: "bash", arguments: { command: "echo fail && exit 1" } }]),
			mockAssistant([{ type: "text", text: "Pivoting after loop block." }], "stop"),
		];

		const blockedCalls: string[] = [];
		const stream = agentLoop(
			[{ role: "user", content: "Run command", timestamp: Date.now() }],
			{ systemPrompt: "Test", messages: [], tools: [createBashTool(tmpDir), createEditTool(tmpDir)] },
			{
				model: { provider: "mock", id: "mock-model" },
				convertToLlm: defaultConvertToLlm,
				beforeToolCall: detector.beforeToolCall,
				afterToolCall: detector.afterToolCall,
			},
			undefined,
			createMockStreamFn(turns),
		);

		for await (const ev of stream) {
			if (ev.type === "tool_execution_end" && ev.isError) {
				const txt = ev.result.content.map((c) => c.text).join("");
				if (txt.includes("Loop detected")) blockedCalls.push(ev.toolCallId);
			}
		}

		assert.deepEqual(blockedCalls, ["c3"], "Expected only c3 to be blocked and c4 allowed after edit reset");
		console.log("PASS [1/4]: LoopDetector blocked 3rd identical call (c3) and reset after edit");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

// ---------------------------------------------------------------------------
// TEST 2: Verification Gate catches premature exit & forces repair turn
// ---------------------------------------------------------------------------
async function testVerificationGate() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-verify-"));
	try {
		// Workspace has 2 bugs: `add` AND `sub`
		await fs.writeFile(
			path.join(tmpDir, "math.mjs"),
			"export const add = (a, b) => a - b;\nexport const sub = (a, b) => a + b;\n",
		);
		await fs.writeFile(
			path.join(tmpDir, "math.test.mjs"),
			`import assert from "node:assert/strict";\nimport { add, sub } from "./math.mjs";\nassert.equal(add(2, 3), 5);\nassert.equal(sub(5, 3), 2);\nconsole.log("ALL PASSED");\n`,
		);

		const verifyGate = createVerificationGate({ rootDir: tmpDir, command: "node math.test.mjs" });
		const turns: AssistantMessage[] = [
			// Turn 1: Fixes ONLY `add`
			mockAssistant([
				{
					type: "toolCall",
					id: "e1",
					name: "edit",
					arguments: { path: "math.mjs", oldText: "export const add = (a, b) => a - b;", newText: "export const add = (a, b) => a + b;" },
				},
			]),
			// Turn 2: Tries to quit early! VerificationGate will run `node math.test.mjs`, fail on `sub`, and force Turn 3
			mockAssistant([{ type: "text", text: "Done fixing math.mjs!" }], "stop"),
			// Turn 3: Sees verification failure injected into context and fixes `sub`
			mockAssistant([
				{
					type: "toolCall",
					id: "e2",
					name: "edit",
					arguments: { path: "math.mjs", oldText: "export const sub = (a, b) => a + b;", newText: "export const sub = (a, b) => a - b;" },
				},
			]),
			// Turn 4: Exits again -> VerificationGate passes -> loop terminates cleanly
			mockAssistant([{ type: "text", text: "Both add and sub are now fixed." }], "stop"),
		];

		const tools = [createReadTool(tmpDir), createEditTool(tmpDir), createWriteTool(tmpDir), createBashTool(tmpDir)];
		const stream = agentLoop(
			[{ role: "user", content: "Fix math.mjs", timestamp: Date.now() }],
			{ systemPrompt: "Test", messages: [], tools },
			{
				model: { provider: "mock", id: "mock-model" },
				convertToLlm: defaultConvertToLlm,
				finishTurn: verifyGate,
			},
			undefined,
			createMockStreamFn(turns),
		);

		const finalMessages = await stream.result();
		const gateInjected = finalMessages.some(
			(m) => m.role === "user" && typeof m.content === "string" && m.content.includes("Verification Gate Failed"),
		);
		assert.equal(gateInjected, true, "Expected VerificationGate to inject failure message on premature exit");
		console.log("PASS [2/4]: VerificationGate caught premature exit & forced repair turn");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

// ---------------------------------------------------------------------------
// TEST 3: Stage 1 Rule-Based Elision prunes old reads & long bash logs
// ---------------------------------------------------------------------------
async function testStage1RuleElision() {
	const longLog = Array.from({ length: 60 }, (_, idx) =>
		idx === 42 ? "AssertionError: expected 5 to equal -1" : `log line ${idx}`,
	).join("\n");

	const messages: AgentMessage[] = [
		{ role: "user", content: "Fix bug", timestamp: 1 },
		// Old Turn 1: read math.ts (later superseded)
		mockAssistant([{ type: "toolCall", id: "r1", name: "read", arguments: { path: "math.ts" } }]),
		{ role: "toolResult", toolCallId: "r1", toolName: "read", content: [{ type: "text", text: "x".repeat(800) }], isError: false, timestamp: 2 },
		// Old Turn 2: 60-line bash log
		mockAssistant([{ type: "toolCall", id: "b1", name: "bash", arguments: { command: "npm test" } }]),
		{ role: "toolResult", toolCallId: "b1", toolName: "bash", content: [{ type: "text", text: `Exit code: 1\n${longLog}` }], isError: true, timestamp: 3 },
		// Recent Turn 3 (protected)
		mockAssistant([{ type: "toolCall", id: "r2", name: "read", arguments: { path: "math.ts" } }]),
		{ role: "toolResult", toolCallId: "r2", toolName: "read", content: [{ type: "text", text: "FRESH_READ_CONTENT" }], isError: false, timestamp: 4 },
		// Recent Turn 4 (protected)
		mockAssistant([{ type: "text", text: "All done" }], "stop"),
	];

	const { messages: pruned, savedChars } = elideStaleToolOutputs(messages, {
		keepRecentTurns: 2,
		maxLinesBeforeElide: 30,
	});

	const r1Text = (pruned[2] as Extract<AgentMessage, { role: "toolResult" }>).content[0].text;
	const b1Text = (pruned[4] as Extract<AgentMessage, { role: "toolResult" }>).content[0].text;
	const r2Text = (pruned[6] as Extract<AgentMessage, { role: "toolResult" }>).content[0].text;

	assert.ok(r1Text.startsWith("[Elided stale read of math.ts"), "Old duplicate read should be elided");
	assert.ok(b1Text.includes("AssertionError"), "Long bash elision should preserve error line");
	assert.equal(r2Text, "FRESH_READ_CONTENT", "Recent read inside keepRecentTurns must stay untouched");
	assert.ok(savedChars > 1000, `Expected significant savedChars, got ${savedChars}`);
	console.log(`PASS [3/4]: Stage 1 Rule Elision saved ${savedChars} chars while protecting recent turns`);
}

// ---------------------------------------------------------------------------
// TEST 4: Stage 2 Structured Handoff triggers under tight contextBudget
// ---------------------------------------------------------------------------
async function testStage2StructuredHandoff() {
	const fakeSummaryJson = JSON.stringify({
		goalAndConstraints: ["Fix calculator bug without changing API"],
		modifiedFiles: [{ path: "calculator.ts", summary: "Fixed subtraction typo" }],
		verifiedCommands: [{ cmd: "node calc.test.mjs", exitCode: 1 }],
		ruledOutHypotheses: ["Not an import path issue"],
		activeBlockers: ["Rounding edge case on negative numbers"],
	});

	const summarizerStreamFn = createMockStreamFn([mockAssistant([{ type: "text", text: fakeSummaryJson }], "stop")]);
	const compactor = createTwoStageCompactor({
		contextBudget: 200, // Artificially tiny budget to force Stage 2
		triggerRatio: 0.5,
		keepRecentTurns: 1,
		fastModel: { provider: "mock", id: "mock-fast" },
		streamFn: summarizerStreamFn,
	});

	const bigHistory: AgentMessage[] = [
		{ role: "user", content: "Fix calculator bug without changing API", timestamp: 1 },
		mockAssistant([{ type: "text", text: "A".repeat(600) }]),
		mockAssistant([{ type: "text", text: "B".repeat(600) }]),
		mockAssistant([{ type: "text", text: "Recent turn preserved" }]),
	];

	const next = await compactor({
		message: bigHistory[3] as AssistantMessage,
		toolResults: [],
		context: { systemPrompt: "System", messages: bigHistory, tools: [] },
		newMessages: bigHistory,
	});

	assert.ok(next && next.context, "Expected compactor to return updated context");
	const firstMsg = next.context.messages[0];
	assert.equal(firstMsg.role, "user");
	assert.ok(
		typeof firstMsg.content === "string" && firstMsg.content.includes("CompactionState:") && firstMsg.content.includes("Not an import path issue"),
		"Expected first compacted message to contain structured CompactionState",
	);
	const lastMsg = next.context.messages[next.context.messages.length - 1];
	assert.ok(
		lastMsg.role === "assistant" && JSON.stringify(lastMsg.content).includes("Recent turn preserved"),
		"Expected recent turn window to be preserved after compaction",
	);
	console.log("PASS [4/4]: Stage 2 Structured Handoff preserved CompactionState & recent window");
}

await testLoopDetector();
await testVerificationGate();
await testStage1RuleElision();
await testStage2StructuredHandoff();
console.log("\nAll 4 Milestone 2 checks passed!");