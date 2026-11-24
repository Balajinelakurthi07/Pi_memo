import * as fs from "node:fs/promises";
import * as path from "node:path";
import { agentLoop } from "./core/agent-loop.js";
import { createMockStreamFn, defaultConvertToLlm } from "./core/llm-boundary.js";
import type { AgentContext, AgentLoopConfig, AssistantMessage, UserMessage } from "./core/types.js";
import { createBashTool } from "./tools/bash.js";
import { createEditTool } from "./tools/edit.js";
import { createReadTool } from "./tools/read.js";
import { createWriteTool } from "./tools/write.js";

async function setupFixture(workspaceDir: string) {
	await fs.mkdir(workspaceDir, { recursive: true });
	await fs.writeFile(
		path.join(workspaceDir, "math.ts"),
		"export function add(a: number, b: number): number {\n  return a - b;\n}\n",
		"utf-8",
	);
	await fs.writeFile(
		path.join(workspaceDir, "math.test.mjs"),
		'import assert from "node:assert";\nimport fs from "node:fs";\nconst code = fs.readFileSync("./math.ts", "utf8");\nassert.ok(code.includes("a + b"), "Expected a + b");\nconsole.log("ALL TESTS PASSED");\n',
		"utf-8",
	);
}



async function main() {
	const workspaceDir = path.resolve("eval/fixtures/math-fix");
	await setupFixture(workspaceDir);

	// 1. Script the 3 turns our Mock LLM will emit
	const baseMeta = { provider: "mock", model: "mock-v1", usage: { input: 10, output: 10, totalTokens: 20 }, timestamp: Date.now() };
	const scriptedTurns: AssistantMessage[] = [
		// Turn 1: Read math.ts
		{
			...baseMeta,
			role: "assistant",
			stopReason: "toolUse",
			content: [{ type: "toolCall", id: "call_1", name: "read", arguments: { path: "math.ts" } }],
		},
		// Turn 2: Edit math.ts + Run test via bash
		{
			...baseMeta,
			role: "assistant",
			stopReason: "toolUse",
			content: [
				{ type: "toolCall", id: "call_2", name: "edit", arguments: { path: "math.ts", oldText: "a - b", newText: "a + b" } },
				{ type: "toolCall", id: "call_3", name: "bash", arguments: { command: "node math.test.mjs" } },
			],
		},
		// Turn 3: Final confirmation text (stopReason: "stop")
		{
			...baseMeta,
			role: "assistant",
			stopReason: "stop",
			content: [{ type: "text", text: "Fixed the bug in math.ts and verified that tests pass." }],
		},
	];

	// 2. Build AgentContext & AgentLoopConfig
	const context: AgentContext = {
		systemPrompt: "You are a minimal coding agent. Use read, edit, write, and bash to solve tasks.",
		messages: [],
		tools: [
			createReadTool(workspaceDir),
			createWriteTool(workspaceDir),
			createEditTool(workspaceDir),
			createBashTool(workspaceDir),
		],
	};

	const config: AgentLoopConfig = {
		model: { provider: "mock", id: "mock-v1" },
		convertToLlm: defaultConvertToLlm,
	};

	// 3. Launch agentLoop and consume EventStream live
	const prompt: UserMessage = { role: "user", content: "Fix the bug in math.ts and run tests.", timestamp: Date.now() };
	const stream = agentLoop([prompt], context, config, undefined, createMockStreamFn(scriptedTurns));

	for await (const event of stream) {
		if (event.type === "turn_start") console.log("\n--- TURN START ---");
		if (event.type === "tool_execution_start") console.log(`[Tool Start] ${event.toolName}`, event.args);
		if (event.type === "tool_execution_end") console.log(`[Tool End]   ${event.toolName} (error=${event.isError})`);
		if (event.type === "message_end" && event.message.role === "assistant") {
			console.log("[Assistant]", JSON.stringify(event.message.content));
		}
	}

	const allNewMessages = await stream.result();
	console.log(`\nRun complete! Total messages generated: ${allNewMessages.length}`);
}

main().catch(console.error);