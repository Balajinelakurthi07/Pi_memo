import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createTwoStageCompactor } from "./compaction/compactor.js";
import { agentLoop } from "./core/agent-loop.js";
import { defaultConvertToLlm } from "./core/llm-boundary.js";
import { createLoopDetector } from "./guards/loop-detector.js";
import { createVerificationGate } from "./guards/verification-gate.js";
import { getProvider } from "./providers/registry.js";
import { LocalSandbox } from "./sandbox/index.js";
import { createBashTool } from "./tools/bash.js";
import { createEditTool } from "./tools/edit.js";
import { createReadTool } from "./tools/read.js";
import { createWriteTool } from "./tools/write.js";
async function resetFixture(workspaceDir) {
    await fs.mkdir(workspaceDir, { recursive: true });
    await fs.writeFile(path.join(workspaceDir, "math.ts"), [
        "export function add(a: number, b: number): number {",
        "  return a - b;",
        "}",
        "",
        "export function sub(a: number, b: number): number {",
        "  return a + b;",
        "}",
        "",
        "export function multiply(a: number, b: number): number {",
        "  return a / b;",
        "}",
        "",
        "export function divide(a: number, b: number): number {",
        "  return a * b;",
        "}",
        "",
    ].join("\n"), "utf-8");
    await fs.writeFile(path.join(workspaceDir, "math.test.mjs"), [
        'import assert from "node:assert";',
        'import { add, sub, multiply, divide } from "./math.ts";',
        "",
        'assert.strictEqual(add(2, 3), 5, "add(2, 3) should be 5");',
        'assert.strictEqual(sub(5, 3), 2, "sub(5, 3) should be 2");',
        'assert.strictEqual(multiply(4, 3), 12, "multiply(4, 3) should be 12");',
        'assert.strictEqual(divide(10, 2), 5, "divide(10, 2) should be 5");',
        'console.log("ALL TESTS PASSED");',
        "",
    ].join("\n"), "utf-8");
}
async function main() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("Missing GEMINI_API_KEY environment variable.");
    }
    const workspaceDir = path.resolve("eval/fixtures/math-fix");
    //await resetFixture(workspaceDir);
    const question = process.argv.slice(2).join(" ").trim() ||
        "Fix the bug in math.ts and verify with node math.test.mjs.";
    const sandbox = new LocalSandbox(workspaceDir);
    const googleProvider = getProvider("google");
    const context = {
        systemPrompt: "You are a minimal coding agent. Use read, edit, write, and bash to solve tasks in the workspace.",
        messages: [],
        tools: [
            createReadTool(sandbox),
            createWriteTool(sandbox),
            createEditTool(sandbox),
            createBashTool(sandbox),
        ],
    };
    const loopDetector = createLoopDetector();
    const verifyGate = createVerificationGate({ rootDir: workspaceDir });
    const compactor = createTwoStageCompactor({
        contextBudget: 32_000,
        fastModel: { provider: "google", id: "gemini-flash-lite-latest" },
        apiKey,
        streamFn: googleProvider.streamFn,
    });
    const config = {
        model: { provider: "google", id: "gemini-3.1-flash-lite-preview" },
        apiKey,
        convertToLlm: defaultConvertToLlm,
        beforeToolCall: loopDetector.beforeToolCall,
        afterToolCall: loopDetector.afterToolCall,
        prepareNextTurn: compactor,
        finishTurn: verifyGate,
    };
    const prompt = {
        role: "user",
        content: question,
        timestamp: Date.now(),
    };
    const stream = agentLoop([prompt], context, config, undefined, googleProvider.streamFn);
    for await (const event of stream) {
        switch (event.type) {
            case "agent_start":
                console.log("=== AGENT START ===");
                break;
            case "turn_start":
                console.log("\n--- TURN START ---");
                break;
            case "tool_execution_start":
                console.log(`[Tool Start] ${event.toolName}`, event.args);
                break;
            case "tool_execution_end":
                console.log(`[Tool End]   ${event.toolName} | isError=${event.isError}`);
                console.log("  Output:", event.result.content[0]?.text);
                break;
            case "message_end":
                if (event.message.role === "assistant") {
                    if (event.message.stopReason === "error") {
                        console.error("[Assistant Error]", event.message.errorMessage);
                    }
                    else {
                        console.log("[Assistant]", JSON.stringify(event.message.content));
                    }
                }
                break;
            case "agent_end":
                console.log("\n=== AGENT END ===");
                break;
        }
    }
    const finalMessages = await stream.result();
    console.log(`Total messages in run: ${finalMessages.length}`);
}
main().catch(console.error);
//# sourceMappingURL=index.js.map