import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createTwoStageCompactor } from "../src/compaction/compactor.js";
import { createHarness, getDefaultContextBudget, type HarnessEvent } from "../src/core/harness.js";
import { createMockStreamFn } from "../src/core/llm-boundary.js";
import {
	CompactionStateSchema,
	DistilledRuleSchema,
	toProviderJsonSchema,
} from "../src/core/schemas.js";
import type { AgentContext, AssistantMessage } from "../src/core/types.js";
import { createLoopDetector } from "../src/guards/loop-detector.js";
import { createVerificationGate } from "../src/guards/verification-gate.js";
import { buildClusterKey, renderRulesMarkdown } from "../src/memory/pattern-distiller.js";
import { createRuleRetriever } from "../src/memory/retriever.js";
import { getProvider } from "../src/providers/registry.js";
import { LocalSandbox } from "../src/sandbox/local-sandbox.js";
import { createBashTool, truncateHeadTail } from "../src/tools/bash.js";
import { createEditTool } from "../src/tools/edit.js";

async function testLocalSandbox() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-sandbox-test-"));
	const sandbox = new LocalSandbox(tmpDir);

	try {
		// 1. Path-jail enforcement
		await assert.rejects(
			() => sandbox.readFile("../outside.txt"),
			/Access denied: path .* escapes sandbox root/,
		);
		await assert.rejects(
			() => sandbox.writeFile("../../evil.txt", "nope"),
			/Access denied: path .* escapes sandbox root/,
		);
		await assert.rejects(
			() => sandbox.readFile("/etc/passwd"),
			/Access denied: path .* escapes sandbox root/,
		);

		// 2. Valid relative read/write
		await sandbox.writeFile("sub/hello.txt", "world");
		const content = await sandbox.readFile("sub/hello.txt");
		assert.equal(content, "world");

		// 3. Destructive command blocking
		await assert.rejects(() => sandbox.exec("rm -rf /"), /Blocked destructive shell command/);
		await assert.rejects(() => sandbox.exec("sudo apt-get update"), /Blocked destructive shell command/);
		await assert.rejects(() => sandbox.exec("mkfs.ext4 /dev/sda1"), /Blocked destructive shell command/);

		// 4. Safe command execution
		const res = await sandbox.exec("echo ok");
		assert.equal(res.exitCode, 0);
		assert.equal(res.stdout.trim(), "ok");
	} finally {
		await sandbox.dispose();
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
	console.log("PASS: LocalSandbox path-jail and command blocking");
}

function testProviderRegistry() {
	for (const name of ["ollama", "openai", "groq", "openrouter", "google", "anthropic"]) {
		const adapter = getProvider(name);
		assert.equal(adapter.name, name);
		assert.equal(typeof adapter.streamFn, "function");
	}

	assert.equal(getProvider("ollama").requiresApiKey, false);
	assert.equal(getProvider("google").requiresApiKey, true);
	assert.throws(() => getProvider("nonexistent-provider"), /Unknown provider/);
	console.log("PASS: getProvider() registry lookup");
}

function testZodSchemas() {
	const validRule = {
		diagnosis: "Missing ESM .js extension in TypeScript import",
		prescription: "Use .js extension in relative imports when moduleResolution is NodeNext",
		triggerKeywords: ["ERR_MODULE_NOT_FOUND", "NodeNext", "import"],
		confidence: 0.9,
	};
	assert.equal(DistilledRuleSchema.safeParse(validRule).success, true);

	// Reject generic trigger keywords
	const genericKeywordRule = {
		...validRule,
		triggerKeywords: ["Exit code: 1", "Command failed"],
	};
	assert.equal(DistilledRuleSchema.safeParse(genericKeywordRule).success, false);

	// Reject out-of-range confidence & too few keywords
	assert.equal(
		DistilledRuleSchema.safeParse({ ...validRule, confidence: 1.5 }).success,
		false,
	);
	assert.equal(
		DistilledRuleSchema.safeParse({ ...validRule, triggerKeywords: ["onlyone"] }).success,
		false,
	);

	// CompactionStateSchema
	const validState = {
		goalAndConstraints: ["Fix bug"],
		modifiedFiles: [{ path: "src/a.ts", summary: "fixed" }],
		verifiedCommands: [{ cmd: "npm test", exitCode: 0 }],
		ruledOutHypotheses: [],
		activeBlockers: [],
	};
	assert.equal(CompactionStateSchema.safeParse(validState).success, true);
	assert.equal(CompactionStateSchema.safeParse({ goalAndConstraints: "bad" }).success, false);

	const jsonSchema = toProviderJsonSchema(DistilledRuleSchema);
	assert.equal(jsonSchema.type, "object");
	assert.ok(jsonSchema.properties);
	console.log("PASS: Zod schema validation & toProviderJsonSchema");
}

async function testMemoryClusteringAndReactiveRetrieval() {
	// 1. Clustering excludes generic exit strings & separates stacks
	const genericOnly = buildClusterKey(["node"], {
		errorSignature: "Exit code: <N>",
		rawSnippet: "Exit code: 1",
	});
	assert.equal(genericOnly, null);

	const nodeKey = buildClusterKey(["node"], {
		errorSignature: "Exit code: <N>",
		rawSnippet: "Exit code: 1\nError: Cannot find module './foo.js'",
	});
	const pyKey = buildClusterKey(["python"], {
		errorSignature: "Exit code: <N>",
		rawSnippet: "Exit code: 1\nError: Cannot find module './foo.js'",
	});
	assert.ok(nodeKey);
	assert.ok(pyKey);
	assert.notEqual(nodeKey.clusterKey, pyKey.clusterKey);

	// 2. Reactive stderr retrieval without duplicating Turn 1 rules
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-retriever-test-"));
	try {
		await fs.mkdir(path.join(tmpDir, ".pi-memo"), { recursive: true });
		const md = renderRulesMarkdown([
			{
				id: "R-01",
				triggerStack: ["node"],
				triggerKeywords: ["build", "dist"],
				diagnosis: "Stale dist",
				prescription: "Run npm run build first.",
				confidence: 0.9,
				sourceEpisodeIds: ["ep-1"],
			},
			{
				id: "R-02",
				triggerStack: ["python"],
				triggerKeywords: ["modulenotfounderror", "pytest"],
				diagnosis: "Missing PYTHONPATH",
				prescription: "Run pytest via python -m pytest.",
				confidence: 0.95,
				sourceEpisodeIds: ["ep-2"],
			},
		]);
		await fs.writeFile(path.join(tmpDir, ".pi-memo", "rules.md"), md, "utf-8");

		const stale = createRuleRetriever({rootDir:tmpDir,repoStack:["node"],taskPrompt:"build"});
		assert.equal(await stale({context:{systemPrompt:"Base",messages:[]},model:{provider:"ollama",id:"qwen"},thinkingLevel:"off"}), undefined);
		await fs.writeFile(path.join(tmpDir,"package.json"),JSON.stringify({scripts:{build:"tsc"}}));
		const retriever = createRuleRetriever({
			rootDir: tmpDir,
			repoStack: ["node"],
			taskPrompt: "Fix the failing build test",
			topK: 3,
		});

		const baseContext: AgentContext = {
			systemPrompt: "Base prompt.",
			messages: [],
		};

		// Turn 1: proactive retrieval injects R-01 (matches build keyword)
		const turn1 = await retriever(
			{ context: baseContext, model: { provider: "ollama", id: "qwen2.5:7b" }, thinkingLevel: "off" },
		);
		assert.ok(turn1?.context?.systemPrompt.includes("[R-01]"));
		assert.ok(!turn1?.context?.systemPrompt.includes("[R-02]"));

		// Turn 2: tool result with isError=true and stderr matching R-02
		const turn2Context: AgentContext = {
			systemPrompt: "Base prompt.",
			messages: [
				{
					role: "toolResult",
					toolCallId: "tc-1",
					toolName: "bash",
					content: [{ type: "text", text: "Exit code: 1\nModuleNotFoundError: No module named 'app'" }],
					details: { exitCode: 1, stderr: "ModuleNotFoundError: No module named 'app'" },
					isError: true,
					timestamp: Date.now(),
				},
			],
		};

		const turn2 = await retriever(
			{ context: turn2Context, model: { provider: "ollama", id: "qwen2.5:7b" }, thinkingLevel: "off" },
		);
		assert.ok(turn2?.context?.systemPrompt.includes("[R-01]"));
		assert.ok(turn2?.context?.systemPrompt.includes("[R-02]"));

		// Ensure no duplication when called again with same toolCallId
		const r01Matches = turn2?.context?.systemPrompt.match(/\[R-01\]/g) ?? [];
		const r02Matches = turn2?.context?.systemPrompt.match(/\[R-02\]/g) ?? [];
		assert.equal(r01Matches.length, 1);
		assert.equal(r02Matches.length, 1);
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
	console.log("PASS: Memory clustering & reactive stderr retrieval");
}

async function testVerificationGateStopsOnApiError() {
	const gate = createVerificationGate({ rootDir: process.cwd(), command: "false" });
	const decision = await gate({
		message: {
			role: "assistant",
			content: [],
			provider: "google",
			model: "gemini-flash-latest",
			usage: { input: 0, output: 0, totalTokens: 0 },
			stopReason: "error",
			errorMessage: "429 RESOURCE_EXHAUSTED",
			timestamp: Date.now(),
		},
		toolResults: [],
		context: { systemPrompt: "", messages: [] },
		newMessages: [],
	});
	assert.deepEqual(decision, { action: "end" });
	console.log("PASS: VerificationGate exits immediately on stopReason=error");
}

async function testLoopDetectorReadThrashing() {
	const detector = createLoopDetector();
	const dummyAssistant: AssistantMessage = {
		role: "assistant",
		content: [],
		provider: "mock",
		model: "mock",
		usage: { input: 0, output: 0, totalTokens: 0 },
		stopReason: "toolUse",
		timestamp: Date.now(),
	};
	const dummyContext: AgentContext = { systemPrompt: "", messages: [] };

	// 1. Reading 4 non-overlapping slices of a large file must be allowed
	const slices = [
		{ offset: 1, limit: 100 },
		{ offset: 250, limit: 101 },
		{ offset: 500, limit: 121 },
		{ offset: 820, limit: 151 },
	];
	for (let i = 0; i < slices.length; i++) {
		const res = await detector.beforeToolCall({
			assistantMessage: dummyAssistant,
			toolCall: { type: "toolCall", id: `r${i}`, name: "read", arguments: { path: "./src/app.ts", ...slices[i] } },
			args: { path: "./src/app.ts", ...slices[i] },
			context: dummyContext,
		});
		assert.equal(res, undefined, `Non-overlapping slice #${i + 1} should be allowed`);
	}

	// 2. Re-reading overlapping ranges 3+ times without editing must be blocked
	const overlappingSlices = [
		{ offset: 1, limit: 100 },   // redundant #1 (100% overlap with 1-100)
		{ offset: 10, limit: 90 },   // redundant #2 (100% overlap with 1-100)
	];
	for (let i = 0; i < overlappingSlices.length; i++) {
		const res = await detector.beforeToolCall({
			assistantMessage: dummyAssistant,
			toolCall: { type: "toolCall", id: `ov${i}`, name: "read", arguments: { path: "src/app.ts", ...overlappingSlices[i] } },
			args: { path: "src/app.ts", ...overlappingSlices[i] },
			context: dummyContext,
		});
		assert.equal(res, undefined, `Redundant read #${i + 1} should still be below threshold`);
	}

	const blocked = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "ov3", name: "read", arguments: { path: "src/app.ts", offset: 20, limit: 80 } },
		args: { path: "src/app.ts", offset: 20, limit: 80 },
		context: dummyContext,
	});
	assert.equal(blocked?.block, true);
	assert.ok(blocked?.reason?.includes("already read"));

	// 3. Successful edit resets read state
	await detector.afterToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "e1", name: "edit", arguments: { path: "src/app.ts", oldText: "a", newText: "b" } },
		args: { path: "src/app.ts", oldText: "a", newText: "b" },
		result: { content: [{ type: "text", text: "ok" }], isError: false },
		isError: false,
		context: dummyContext,
	});

	const afterEdit = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "r5", name: "read", arguments: { path: "src/app.ts", offset: 1, limit: 100 } },
		args: { path: "src/app.ts", offset: 1, limit: 100 },
		context: dummyContext,
	});
	assert.equal(afterEdit, undefined);
	console.log("PASS: LoopDetector range-aware read-thrashing guard & reset after edit");
}

function testContextBudgetDefaults() {
	assert.equal(getDefaultContextBudget("ollama"), 12_000);
	assert.equal(getDefaultContextBudget("google"), 40_000);
	assert.equal(getDefaultContextBudget("openai-compat"), 40_000);
	assert.equal(getDefaultContextBudget("anthropic"), 40_000);
	console.log("PASS: Provider-aware contextBudget defaults");
}

async function testCompactorCooldownAndDidCompact() {
	const summaryJson = JSON.stringify({
		goalAndConstraints: ["Fix bug"],
		modifiedFiles: [],
		verifiedCommands: [],
		ruledOutHypotheses: [],
		activeBlockers: [],
	});
	const compactor = createTwoStageCompactor({
		contextBudget: 100,
		keepRecentTurns: 1,
		fastModel: { provider: "mock", id: "mock" },
		streamFn: createMockStreamFn([
			{
				role: "assistant",
				content: [{ type: "text", text: summaryJson }],
				provider: "mock",
				model: "mock",
				usage: { input: 10, output: 10, totalTokens: 20 },
				stopReason: "stop",
				timestamp: Date.now(),
			},
		]),
	});

	// Turn 1: below 80% -> didCompact: false, no context returned
	const smallRes = await compactor({
		message: {
			role: "assistant",
			content: [{ type: "text", text: "hi" }],
			provider: "mock",
			model: "mock",
			usage: { input: 1, output: 1, totalTokens: 2 },
			stopReason: "stop",
			timestamp: Date.now(),
		},
		toolResults: [],
		context: {
			systemPrompt: "sys",
			messages: [{ role: "user", content: "short", timestamp: 1 }],
		},
		newMessages: [],
	});
	assert.equal(smallRes?.compaction?.didCompact, false);
	assert.equal(smallRes?.context, undefined);

	// Turn 2: above 80% with 2 assistant turns -> triggers Stage 2
	const bigMessages = [
		{ role: "user" as const, content: "x".repeat(600), timestamp: 1 },
		{
			role: "assistant" as const,
			content: [{ type: "text" as const, text: "y".repeat(600) }],
			provider: "mock",
			model: "mock",
			usage: { input: 1, output: 1, totalTokens: 2 },
			stopReason: "stop" as const,
			timestamp: 2,
		},
		{ role: "user" as const, content: "z".repeat(600), timestamp: 3 },
		{
			role: "assistant" as const,
			content: [{ type: "text" as const, text: "recent" }],
			provider: "mock",
			model: "mock",
			usage: { input: 1, output: 1, totalTokens: 2 },
			stopReason: "stop" as const,
			timestamp: 4,
		},
	];
	const bigRes = await compactor({
		message: bigMessages[3],
		toolResults: [],
		context: { systemPrompt: "sys", messages: bigMessages },
		newMessages: [],
	});
	assert.equal(bigRes?.compaction?.didCompact, true);
	assert.equal(bigRes?.compaction?.stage, 2);

	// Turn 3 (within 5-turn cooldown): Stage 2 must NOT run even if > 80%
	const cooldownRes = await compactor({
		message: bigMessages[3],
		toolResults: [],
		context: { systemPrompt: "sys", messages: bigMessages },
		newMessages: [],
	});
	assert.equal(cooldownRes?.compaction?.didCompact, false);
	console.log("PASS: Compactor cooldown & accurate didCompact");
}

async function testHarnessMaxTurnsEnforcement() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-maxturns-"));
	try {
		const scriptedTurn: AssistantMessage = {
			role: "assistant",
			content: [{ type: "toolCall", id: "tc-1", name: "bash", arguments: { command: "echo hi" } }],
			provider: "mock",
			model: "mock",
			usage: { input: 5, output: 5, totalTokens: 10 },
			stopReason: "toolUse",
			timestamp: Date.now(),
		};
		const harness = createHarness({
			mode: "guards",
			provider: "ollama",
			model: "mock",
			rootDir: tmpDir,
			maxTurns: 3,
			saveSession: false,
			streamFn: createMockStreamFn([scriptedTurn, scriptedTurn, scriptedTurn, scriptedTurn, scriptedTurn]),
		});
		const result = await harness.run("Loop forever");
		assert.equal(result.turns, 3);
		assert.equal(result.outcome, "max_turns_reached");
		console.log("PASS: createHarness enforces maxTurns=3 and sets outcome=max_turns_reached");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

async function testBashHeadTailTruncation() {
	const longHead = "HEADER_START\n" + "a".repeat(10_000);
	const longMiddle = "m".repeat(20_000);
	const tailTraceback = "\nAssertionError: expected 1 to equal 2\nFAILED tests/test_foo.py::test_bar";
	const truncated = truncateHeadTail(longHead + longMiddle + tailTraceback, 1_000);
	assert.ok(truncated.startsWith("HEADER_START"));
	assert.ok(truncated.includes("... [truncated "));
	assert.ok(truncated.endsWith(tailTraceback));

	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-bash-trunc-"));
	try {
		const bash = createBashTool(new LocalSandbox(tmpDir));
		const res = await bash.execute(
			"b1",
			{ command: 'node -e "console.log(\'HEAD_MARKER\'); console.log(\'x\'.repeat(25000)); console.log(\'TAIL_TRACEBACK\')"' },
			undefined,
		);
		const text = res.content[0].text;
		assert.ok(text.includes("HEAD_MARKER"));
		assert.ok(text.includes("... [truncated "));
		assert.ok(text.includes("TAIL_TRACEBACK"));
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
	console.log("PASS: Bash head+tail truncation preserves tail traceback");
}

async function testStage1GatedBehind60PercentBudget() {
	const compactor = createTwoStageCompactor({
		contextBudget: 40_000, // 60% = 24,000 tokens (~96,000 chars)
		keepRecentTurns: 1,
		fastModel: { provider: "mock", id: "mock" },
		streamFn: createMockStreamFn([]),
	});

	// ~500 tokens with a stale read — well under 60% of 40,000, so Stage 1 must NOT fire
	const messages = [
		{ role: "user" as const, content: "Fix bug", timestamp: 1 },
		{
			role: "assistant" as const,
			content: [{ type: "toolCall" as const, id: "r1", name: "read", arguments: { path: "a.ts" } }],
			provider: "mock",
			model: "mock",
			usage: { input: 1, output: 1, totalTokens: 2 },
			stopReason: "toolUse" as const,
			timestamp: 2,
		},
		{
			role: "toolResult" as const,
			toolCallId: "r1",
			toolName: "read",
			content: [{ type: "text" as const, text: "x".repeat(2000) }],
			isError: false,
			timestamp: 3,
		},
		{
			role: "assistant" as const,
			content: [{ type: "toolCall" as const, id: "r2", name: "read", arguments: { path: "a.ts" } }],
			provider: "mock",
			model: "mock",
			usage: { input: 1, output: 1, totalTokens: 2 },
			stopReason: "toolUse" as const,
			timestamp: 4,
		},
		{
			role: "toolResult" as const,
			toolCallId: "r2",
			toolName: "read",
			content: [{ type: "text" as const, text: "fresh" }],
			isError: false,
			timestamp: 5,
		},
	];

	const res = await compactor({
		message: messages[3],
		toolResults: [messages[4]],
		context: { systemPrompt: "sys", messages },
		newMessages: [],
	});
	assert.equal(res?.compaction?.didCompact, false);
	assert.equal(res?.context, undefined);
	console.log("PASS: Stage-1 compaction gated behind 60% contextBudget");
}

async function testEditRejectsNoOp() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-noop-edit-"));
	try {
		const sandbox = new LocalSandbox(tmpDir);
		await sandbox.writeFile("foo.ts", "const x = 1;\n");
		const editTool = createEditTool(sandbox);
		const res = await editTool.execute(
			"e1",
			{ path: "foo.ts", oldText: "const x = 1;", newText: "const x = 1;" },
			undefined,
		);
		assert.equal(res.isError, true);
		assert.ok(res.content[0].text.includes("No-op edit rejected"));
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
	console.log("PASS: Edit tool rejects no-op edits");
}

async function testLoopDetectorBashReadBypass() {
	const detector = createLoopDetector();
	const dummyAssistant: AssistantMessage = {
		role: "assistant",
		content: [],
		provider: "mock",
		model: "mock",
		usage: { input: 0, output: 0, totalTokens: 0 },
		stopReason: "toolUse",
		timestamp: Date.now(),
	};
	const dummyContext: AgentContext = { systemPrompt: "", messages: [] };

	// Initial read (1-100) + 2 redundant reads via `read`/`sed -n` allowed; 3rd redundant read blocked
	const initialRead = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "r1", name: "read", arguments: { path: "src/foo.py", offset: 1, limit: 100 } },
		args: { path: "src/foo.py", offset: 1, limit: 100 },
		context: dummyContext,
	});
	assert.equal(initialRead, undefined);

	const sedRedundant1 = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "b2", name: "bash", arguments: { command: "sed -n '1,50p' src/foo.py" } },
		args: { command: "sed -n '1,50p' src/foo.py" },
		context: dummyContext,
	});
	assert.equal(sedRedundant1, undefined);

	const sedRedundant2 = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "b3", name: "bash", arguments: { command: "sed -n '20,80p' src/foo.py" } },
		args: { command: "sed -n '20,80p' src/foo.py" },
		context: dummyContext,
	});
	assert.equal(sedRedundant2, undefined);

	// 3rd redundant inspection via `sed -n` on overlapping range of src/foo.py must be blocked
	const sedRedundant3 = await detector.beforeToolCall({
		assistantMessage: dummyAssistant,
		toolCall: { type: "toolCall", id: "b4", name: "bash", arguments: { command: "sed -n '10,60p' ./src/foo.py" } },
		args: { command: "sed -n '10,60p' ./src/foo.py" },
		context: dummyContext,
	});
	assert.equal(sedRedundant3?.block, true);
	assert.ok(sedRedundant3?.reason?.includes("src/foo.py"));
	console.log("PASS: LoopDetector catches bash sed/cat/head/tail read-thrashing bypass");
}

async function testVerificationGatePrematureStopsAndCleanExit() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-vgate-"));
	try {
		// (a) Unexecuted intent announcement ("Let me check marshalling.py:") triggers retry without verifyCmd
		let outcomeA: boolean | undefined;
		const gateA = createVerificationGate({
			rootDir: tmpDir,
			maxRetries: 2,
			onOutcome: (p) => {
				outcomeA = p;
			},
		});
		const intentStop = await gateA({
			message: {
				role: "assistant",
				content: [{ type: "text", text: "Let me check marshalling.py:" }],
				provider: "ollama",
				model: "qwen3.5:9b",
				usage: { input: 5, output: 5, totalTokens: 10 },
				stopReason: "stop",
				timestamp: Date.now(),
			},
			toolResults: [],
			context: { systemPrompt: "", messages: [] },
			newMessages: [],
		});
		assert.equal(intentStop?.action, "continue");
		assert.ok(String(intentStop?.messages?.[0]?.content).includes("Execute the next tool call now."));
		assert.equal(outcomeA, undefined);

		// (b) Stopping right after a failed bash call (isError: true) triggers retry without verifyCmd
		const gateB = createVerificationGate({ rootDir: tmpDir, maxRetries: 2 });
		const failedBashTurnMsg: AssistantMessage = {
			role: "assistant",
			content: [{ type: "text", text: "Looks like pytest failed." }],
			provider: "ollama",
			model: "qwen3.5:9b",
			usage: { input: 5, output: 5, totalTokens: 10 },
			stopReason: "stop",
			timestamp: Date.now(),
		};
		const trailingErrorStop = await gateB({
			message: failedBashTurnMsg,
			toolResults: [],
			context: {
				systemPrompt: "",
				messages: [
					{
						role: "assistant",
						content: [{ type: "toolCall", id: "b1", name: "bash", arguments: { command: "pytest" } }],
						provider: "ollama",
						model: "qwen3.5:9b",
						usage: { input: 5, output: 5, totalTokens: 10 },
						stopReason: "toolUse",
						timestamp: Date.now() - 10,
					},
					{
						role: "toolResult",
						toolCallId: "b1",
						toolName: "bash",
						content: [{ type: "text", text: "Exit code: 1\nFAILED test_foo" }],
						isError: true,
						timestamp: Date.now() - 5,
					},
					failedBashTurnMsg,
				],
			},
			newMessages: [],
		});
		assert.equal(trailingErrorStop?.action, "continue");
		assert.ok(String(trailingErrorStop?.messages?.[0]?.content).includes("Execute the next tool call now."));

		// (c) Clean completion after a passing test exits immediately with outcome=true
		let outcomeC: boolean | undefined;
		const gateC = createVerificationGate({
			rootDir: tmpDir,
			command: "node -e \"process.exit(0)\"",
			onOutcome: (p) => {
				outcomeC = p;
			},
		});
		const cleanStopMsg: AssistantMessage = {
			role: "assistant",
			content: [{ type: "text", text: "Fixed the bug and all tests pass." }],
			provider: "ollama",
			model: "qwen3.5:9b",
			usage: { input: 5, output: 5, totalTokens: 10 },
			stopReason: "stop",
			timestamp: Date.now(),
		};
		const cleanDecision = await gateC({
			message: cleanStopMsg,
			toolResults: [],
			context: {
				systemPrompt: "",
				messages: [
					{
						role: "toolResult",
						toolCallId: "b2",
						toolName: "bash",
						content: [{ type: "text", text: "Exit code: 0\nALL TESTS PASSED" }],
						isError: false,
						timestamp: Date.now() - 5,
					},
					cleanStopMsg,
				],
			},
			newMessages: [],
		});
		assert.deepEqual(cleanDecision, { action: "end" });
		assert.equal(outcomeC, true);
		console.log("PASS: VerificationGate catches unexecuted intent, trailing tool error, and clean exit");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

async function testHarnessOnEventStreaming() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-events-"));
	try {
		const events: HarnessEvent[] = [];
		const harness = createHarness({
			mode: "guards",
			provider: "ollama",
			model: "mock",
			rootDir: tmpDir,
			saveSession: false,
			onEvent: (ev) => events.push(ev),
			streamFn: createMockStreamFn([
				{
					role: "assistant",
					content: [{ type: "toolCall", id: "b1", name: "bash", arguments: { command: "echo streamed" } }],
					provider: "mock",
					model: "mock",
					usage: { input: 5, output: 5, totalTokens: 10 },
					stopReason: "toolUse",
					timestamp: Date.now(),
				},
				{
					role: "assistant",
					content: [{ type: "text", text: "Done streaming." }],
					provider: "mock",
					model: "mock",
					usage: { input: 5, output: 5, totalTokens: 10 },
					stopReason: "stop",
					timestamp: Date.now(),
				},
			]),
		});

		const res = await harness.run("Run echo");
		assert.equal(res.outcome, "success");
		assert.ok(events.some((e) => e.type === "turn_start" && e.turn === 1));
		assert.ok(events.some((e) => e.type === "tool_call" && e.toolName === "bash" && e.argsSummary.includes("echo streamed")));
		assert.ok(events.some((e) => e.type === "tool_result" && e.toolName === "bash" && !e.isError));
		assert.ok(events.some((e) => e.type === "assistant_text" && e.text === "Done streaming."));
		console.log("PASS: createHarness emits real-time HarnessEvent stream via onEvent");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

async function main() {
	await testLocalSandbox();
	testProviderRegistry();
	testZodSchemas();
	await testMemoryClusteringAndReactiveRetrieval();
	await testVerificationGateStopsOnApiError();
	await testLoopDetectorReadThrashing();
	testContextBudgetDefaults();
	await testCompactorCooldownAndDidCompact();
	await testHarnessMaxTurnsEnforcement();
	await testBashHeadTailTruncation();
	await testStage1GatedBehind60PercentBudget();
	await testEditRejectsNoOp();
	await testLoopDetectorBashReadBypass();
	await testVerificationGatePrematureStopsAndCleanExit();
	await testHarnessOnEventStreaming();
	console.log("ALL ARCHITECTURE UPGRADE TESTS PASSED");
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
