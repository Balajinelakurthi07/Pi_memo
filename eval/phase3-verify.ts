import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { agentLoop } from "../src/core/agent-loop.js";
import { createMockStreamFn, defaultConvertToLlm } from "../src/core/llm-boundary.js";
import type { AssistantMessage } from "../src/core/types.js";
import { createEpisodeRecorder } from "../src/memory/episode-store.js";
import { distillRulesFromEpisodes } from "../src/memory/pattern-distiller.js";
import { createRuleRetriever } from "../src/memory/retriever.js";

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

async function runPhase3Test() {
	const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-p3-"));
	try {
		await fs.writeFile(path.join(tmpDir, "package.json"), JSON.stringify({ name: "demo-app", scripts: { build: "tsc" } }));
		await fs.writeFile(path.join(tmpDir, "tsconfig.json"), "{}");

		const dummyTool = {
			name: "bash",
			label: "bash",
			description: "run cmd",
			parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
			executionMode: "sequential" as const,
			execute: async (_id: string, args: Record<string, unknown>) => ({
				content: [{ type: "text" as const, text: `ran ${String(args.command)}` }],
				details: undefined,
			}),
		};

		// Episode 1: bash fails with missing dist file, then recovers via npm run build
		const ep1 = createEpisodeRecorder({ rootDir: tmpDir, taskPrompt: "Run compiled dist tests" });
		await ep1.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "1", name: "bash", arguments: { command: "node dist/index.js" } },
			args: { command: "node dist/index.js" },
			result: {
				content: [{ type: "text", text: "Error: Cannot find module '/tmp/ep1/dist/index.js' at line 12:4" }],
				details: undefined,
			},
			isError: true,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep1.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "2", name: "bash", arguments: { command: "npm run build" } },
			args: { command: "npm run build" },
			result: { content: [{ type: "text", text: "Build succeeded" }], details: undefined },
			isError: false,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		const savedEp1 = await ep1.finalize("success", 2);

		// Episode 2: same normalized error class in a different path, recovered again
		const ep2 = createEpisodeRecorder({ rootDir: tmpDir, taskPrompt: "Execute dist entrypoint" });
		await ep2.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "3", name: "bash", arguments: { command: "node dist/index.js" } },
			args: { command: "node dist/index.js" },
			result: {
				content: [{ type: "text", text: "Error: Cannot find module '/tmp/ep2/dist/index.js' at line 88:2" }],
				details: undefined,
			},
			isError: true,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		await ep2.afterToolCall({
			assistantMessage: mockAssistant([]),
			toolCall: { type: "toolCall", id: "4", name: "bash", arguments: { command: "npm run build" } },
			args: { command: "npm run build" },
			result: { content: [{ type: "text", text: "Build succeeded" }], details: undefined },
			isError: false,
			context: { systemPrompt: "", messages: [], tools: [] },
		});
		const savedEp2 = await ep2.finalize("success", 2);

		assert.equal(
			savedEp1.transitions[0].errorSignature,
			savedEp2.transitions[0].errorSignature,
			"Normalized signatures should match across episodes",
		);
		console.log("PASS [1/3]: EpisodeStore recorded normalized failure->recovery transitions");

		// Distill rules into .pi-memo/rules.md
		const distillerReply = JSON.stringify({
			diagnosis: "Compiled dist artifacts are not built before running node on dist outputs.",
			prescription: "Run `npm run build` before executing files under dist/.",
			triggerKeywords: ["dist", "module", "build"],
			confidence: 0.92,
		});
		const distillerStream = createMockStreamFn([mockAssistant([{ type: "text", text: distillerReply }], "stop")]);
		const rules = await distillRulesFromEpisodes({
			rootDir: tmpDir,
			fastModel: { provider: "mock", id: "mock-fast" },
			streamFn: distillerStream,
			minOccurrences: 2,
		});

		assert.equal(rules.length, 1);
		assert.equal(rules[0].id, "R-01");
		const rulesMd = await fs.readFile(path.join(tmpDir, ".pi-memo", "rules.md"), "utf-8");
		assert.ok(rulesMd.includes("## Rule R-01"));
		console.log("PASS [2/3]: PatternDistiller promoted recurring pattern into .pi-memo/rules.md");

		// Verify Retriever injects R-01 into systemPrompt during prepareRequest
		let capturedSystemPrompt = "";
		const agentStreamFn = createMockStreamFn([mockAssistant([{ type: "text", text: "Done" }], "stop")]);
		const retriever = createRuleRetriever({
			rootDir: tmpDir,
			repoStack: ["node", "typescript"],
			taskPrompt: "Fix and run dist build output",
			topK: 3,
		});

		const loop = agentLoop(
			[{ role: "user", content: "Fix and run dist build output", timestamp: Date.now() }],
			{ systemPrompt: "Base system prompt", messages: [], tools: [dummyTool] },
			{
				model: { provider: "mock", id: "mock-model" },
				convertToLlm: defaultConvertToLlm,
				prepareRequest: async (req, signal) => {
					const updated = await retriever(req, signal);
					capturedSystemPrompt = updated?.context?.systemPrompt ?? req.context.systemPrompt;
					return updated;
				},
			},
			undefined,
			agentStreamFn,
		);
		await loop.result();

		assert.ok(
			capturedSystemPrompt.includes("Run `npm run build` before executing files under dist/."),
			"Expected systemPrompt to include distilled rule R-01",
		);
		console.log("PASS [3/3]: RuleRetriever injected relevant rule into systemPrompt via prepareRequest");
	} finally {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
}

await runPhase3Test();
console.log("\nAll 3 Milestone 3 checks passed!");