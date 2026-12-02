import * as fs from "node:fs/promises";
import * as path from "node:path";
import { LocalSandbox } from "../sandbox/local-sandbox.js";
const UNEXECUTED_INTENT_RE = /\b(let me|i will|i'll|next,?\s+i)\s+(check|read|inspect|edit|run|fix)\b/i;
async function fileExists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
function hasTrailingToolError(messages, currentAssistantMsg) {
    for (let i = messages.length - 1; i >= 0; i--) {
        const msg = messages[i];
        if (msg === currentAssistantMsg)
            continue;
        if (msg.role === "assistant") {
            // Reached the assistant turn that produced the preceding tool calls
            break;
        }
        if (msg.role === "toolResult" && msg.isError) {
            return true;
        }
    }
    return false;
}
function announcesUnexecutedNextStep(assistantText) {
    const trimmed = assistantText.trim();
    if (!trimmed)
        return false;
    return trimmed.endsWith(":") || UNEXECUTED_INTENT_RE.test(trimmed);
}
export function createVerificationGate(options) {
    const maxRetries = options.maxRetries ?? 3;
    const timeoutMs = options.timeoutMs ?? 20_000;
    const sandbox = options.sandbox ?? new LocalSandbox(options.rootDir);
    let retryCount = 0;
    // 3 states: undefined = not checked yet, null = checked & none found, string = command to run
    let detectedCommand = options.command;
    async function resolveCommand() {
        if (detectedCommand !== undefined) {
            return detectedCommand;
        }
        const hasTsConfig = await fileExists(path.join(options.rootDir, "tsconfig.json"));
        const pkgPath = path.join(options.rootDir, "package.json");
        if (await fileExists(pkgPath)) {
            try {
                const raw = await fs.readFile(pkgPath, "utf-8");
                const pkg = JSON.parse(raw);
                const testScript = pkg.scripts?.test;
                const hasRealTest = Boolean(testScript && !testScript.includes("no test specified"));
                if (hasTsConfig && hasRealTest) {
                    detectedCommand = "npx tsc --noEmit && npm test";
                    return detectedCommand;
                }
                if (hasRealTest) {
                    detectedCommand = "npm test";
                    return detectedCommand;
                }
            }
            catch {
                // Ignore malformed package.json and continue checking other runners
            }
        }
        if (hasTsConfig) {
            detectedCommand = "npx tsc --noEmit";
            return detectedCommand;
        }
        if ((await fileExists(path.join(options.rootDir, "pyproject.toml"))) ||
            (await fileExists(path.join(options.rootDir, "pytest.ini")))) {
            detectedCommand = "pytest -q";
            return detectedCommand;
        }
        if (await fileExists(path.join(options.rootDir, "Cargo.toml"))) {
            detectedCommand = "cargo test --quiet";
            return detectedCommand;
        }
        // Fallback for lightweight Node test fixtures (e.g., calc.test.mjs, math.test.js)
        const entries = await fs.readdir(options.rootDir);
        const standaloneTest = entries.find((name) => /\.test\.(mjs|js)$/.test(name));
        if (standaloneTest) {
            detectedCommand = `node ${standaloneTest}`;
            return detectedCommand;
        }
        detectedCommand = null;
        return null;
    }
    return async (lastTurn, signal) => {
        // 0. Never trigger verification repair turns on API/quota/transport errors
        if (lastTurn.message.stopReason === "error") {
            options.onOutcome?.(false);
            return { action: "end" };
        }
        // 1. If the assistant emitted tool calls, it is NOT trying to finish yet.
        const hasToolCalls = lastTurn.message.content.some((block) => block.type === "toolCall");
        if (hasToolCalls) {
            return undefined;
        }
        // 2. Catch premature stops after a failed tool call or unexecuted intent announcement
        const assistantText = lastTurn.message.content
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("\n");
        const trailingError = hasTrailingToolError(lastTurn.context.messages, lastTurn.message);
        const unexecutedIntent = announcesUnexecutedNextStep(assistantText);
        if (trailingError || unexecutedIntent) {
            if (retryCount < maxRetries) {
                retryCount++;
                return {
                    action: "continue",
                    messages: [
                        {
                            role: "user",
                            content: "You stopped before completing the task (last tool call failed or you announced a next step without calling a tool). Execute the next tool call now.",
                            timestamp: Date.now(),
                        },
                    ],
                };
            }
            // Exhausted retries while still having an unresolved trailing error
            if (trailingError) {
                options.onOutcome?.(false);
                return { action: "end" };
            }
        }
        // 3. Find what verification command applies to this workspace.
        const cmd = await resolveCommand();
        if (!cmd) {
            options.onOutcome?.(true);
            return { action: "end" };
        }
        // 4. Execute the verification command inside the sandbox.
        try {
            const res = await sandbox.exec(cmd, timeoutMs, signal);
            if (!res.timedOut && res.exitCode === 0) {
                options.onOutcome?.(true);
                return { action: "end" };
            }
            if (retryCount >= maxRetries) {
                options.onOutcome?.(false);
                return { action: "end" };
            }
            retryCount++;
            const combinedOutput = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
            const tailOutput = combinedOutput.slice(-2500) || (res.timedOut ? `Timed out after ${timeoutMs}ms` : "");
            const exitCode = res.timedOut ? "timeout" : res.exitCode;
            return {
                action: "continue",
                messages: [
                    {
                        role: "user",
                        content: `[Verification Gate Failed — Attempt ${retryCount}/${maxRetries}]\n` +
                            `Command \`${cmd}\` exited with code ${exitCode}:\n\n` +
                            `${tailOutput}\n\n` +
                            `Inspect the error above, fix the remaining issue, and verify again.`,
                        timestamp: Date.now(),
                    },
                ],
            };
        }
        catch (err) {
            if (retryCount >= maxRetries) {
                options.onOutcome?.(false);
                return { action: "end" };
            }
            retryCount++;
            const msg = err instanceof Error ? err.message : String(err);
            return {
                action: "continue",
                messages: [
                    {
                        role: "user",
                        content: `[Verification Gate Failed — Attempt ${retryCount}/${maxRetries}]\n` +
                            `Command \`${cmd}\` failed to execute:\n\n` +
                            `${msg}\n\n` +
                            `Inspect the error above, fix the remaining issue, and verify again.`,
                        timestamp: Date.now(),
                    },
                ],
            };
        }
    };
}
//# sourceMappingURL=verification-gate.js.map