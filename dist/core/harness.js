import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createTwoStageCompactor } from "../compaction/compactor.js";
import { agentLoop } from "./agent-loop.js";
import { defaultConvertToLlm, getDefaultRateLimiter } from "./llm-boundary.js";
import { createLoopDetector } from "../guards/loop-detector.js";
import { createVerificationGate } from "../guards/verification-gate.js";
import { createEpisodeRecorder } from "../memory/episode-store.js";
import { createRuleRetriever } from "../memory/retriever.js";
import { saveSessionTranscript } from "../memory/session-store.js";
import { getProvider } from "../providers/registry.js";
import { DockerSandbox, LocalSandbox } from "../sandbox/index.js";
import { createBashTool, createEditTool, createReadTool, createWriteTool } from "../tools/index.js";
async function fileExists(targetPath) {
    try {
        await fs.access(targetPath);
        return true;
    }
    catch {
        return false;
    }
}
export async function detectRepoStack(rootDir) {
    const stack = [];
    if (await fileExists(path.join(rootDir, "package.json")))
        stack.push("node");
    if (await fileExists(path.join(rootDir, "tsconfig.json")))
        stack.push("typescript");
    if ((await fileExists(path.join(rootDir, "pyproject.toml"))) ||
        (await fileExists(path.join(rootDir, "requirements.txt")))) {
        stack.push("python");
    }
    if (await fileExists(path.join(rootDir, "Cargo.toml")))
        stack.push("rust");
    return stack;
}
function createSandboxForConfig(config) {
    const kind = config.sandbox ?? "local";
    if (kind === "docker") {
        return new DockerSandbox({
            rootDir: config.rootDir,
            image: config.dockerImage,
        });
    }
    return new LocalSandbox(config.rootDir);
}
function summarizeToolArgs(toolName, args) {
    if (toolName === "read") {
        const p = typeof args.path === "string" ? args.path : "";
        const offset = typeof args.offset === "number" ? args.offset : undefined;
        const limit = typeof args.limit === "number" ? args.limit : undefined;
        if (offset !== undefined || limit !== undefined) {
            const start = offset ?? 1;
            const end = start + (limit ?? 200) - 1;
            return `${p}:${start}-${end}`;
        }
        return p;
    }
    if (toolName === "edit" || toolName === "write") {
        return typeof args.path === "string" ? args.path : "";
    }
    if (toolName === "bash") {
        const cmd = typeof args.command === "string" ? args.command.replace(/\s+/g, " ").trim() : "";
        return cmd.length > 80 ? `"${cmd.slice(0, 77)}..."` : `"${cmd}"`;
    }
    const raw = JSON.stringify(args);
    return raw.length > 80 ? `${raw.slice(0, 77)}...` : raw;
}
export function getDefaultContextBudget(provider) {
    const normalized = provider.trim().toLowerCase();
    return normalized === "ollama" ? 12_000 : 40_000;
}
export function createHarness(config) {
    const rootDir = path.resolve(config.rootDir);
    const memoRootDir = path.resolve(config.memoRootDir ?? rootDir);
    const contextBudget = config.contextBudget ?? getDefaultContextBudget(config.provider);
    const maxTurns = config.maxTurns ?? 25;
    const sandboxKind = config.sandbox ?? "local";
    const sandbox = createSandboxForConfig({ ...config, rootDir });
    const useGuards = config.mode !== "baseline";
    const useCompaction = config.mode === "compaction" || config.mode === "full";
    const useMemory = config.mode === "full";
    const rateLimiter = getDefaultRateLimiter();
    if (config.rpm !== undefined) {
        rateLimiter.setMaxRequestsPerMinute(config.rpm);
    }
    const providerAdapter = config.streamFn ? undefined : getProvider(config.provider);
    const resolvedApiKey = config.apiKey ?? providerAdapter?.getApiKey();
    if (providerAdapter?.requiresApiKey && !resolvedApiKey) {
        throw new Error(`Missing API key for provider "${config.provider}".`);
    }
    const activeStreamFn = config.streamFn ?? providerAdapter.streamFn;
    const compactorStreamFn = config.compactorStreamFn ?? activeStreamFn;
    async function run(promptText, signal) {
        const startedAt = Date.now();
        const repoStack = config.repoStack ?? (await detectRepoStack(rootDir));
        let verificationPassed = true;
        const loopDetector = createLoopDetector();
        const verificationGate = createVerificationGate({
            rootDir,
            sandbox,
            command: config.verifyCmd,
            maxRetries: config.maxVerificationRetries,
            onOutcome: (passed) => {
                verificationPassed = passed;
            },
        });
        const compactor = createTwoStageCompactor({
            contextBudget,
            fastModel: { provider: config.provider, id: config.model },
            apiKey: resolvedApiKey,
            streamFn: compactorStreamFn,
        });
        const episodeRecorder = createEpisodeRecorder({
            rootDir: memoRootDir,
            taskPrompt: promptText,
        });
        const ruleRetriever = createRuleRetriever({
            rootDir: memoRootDir,
            repoStack,
            taskPrompt: promptText,
        });
        const metrics = {
            outcome: "success",
            turns: 0,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            loopBlocks: 0,
            verificationRetries: 0,
            rulesInjected: 0,
            compactionEvents: 0,
            toolCalls: 0,
        };
        let hitMaxTurns = false;
        const extraEvents = [];
        let lastInjectedRuleIds = "";
        const context = {
            systemPrompt: config.systemPrompt ??
                "You are a minimal coding agent. Use read, edit, write, and bash to solve tasks in the workspace.\nAll bash and file tools execute directly inside the repository root (`cwd`). Do not run `cd /testbed` or `cd /workspace`.",
            messages: [],
            tools: [
                createReadTool(sandbox),
                createWriteTool(sandbox),
                createEditTool(sandbox),
                createBashTool(sandbox),
            ],
        };
        const loopConfig = {
            model: { provider: config.provider, id: config.model },
            apiKey: resolvedApiKey,
            maxTurns,
            convertToLlm: defaultConvertToLlm,
            beforeToolCall: async (input, toolSignal) => {
                if (metrics.turns >= maxTurns) {
                    hitMaxTurns = true;
                    return {
                        block: true,
                        terminate: true,
                        reason: `Max turns (${maxTurns}) reached.`,
                    };
                }
                if (useGuards) {
                    const res = await loopDetector.beforeToolCall(input, toolSignal);
                    if (res?.block) {
                        metrics.loopBlocks++;
                        config.onEvent?.({
                            type: "loop_block",
                            turn: metrics.turns,
                            reason: res.reason ?? "Loop detected",
                        });
                    }
                    return res;
                }
                return undefined;
            },
            afterToolCall: useGuards || (useMemory && !config.freezeMemory)
                ? async (input, toolSignal) => {
                    if (useGuards) {
                        await loopDetector.afterToolCall(input, toolSignal);
                    }
                    if (useMemory && !config.freezeMemory) {
                        await episodeRecorder.afterToolCall(input, toolSignal);
                    }
                    return undefined;
                }
                : undefined,
            prepareRequest: useMemory
                ? async (req, reqSignal) => {
                    const updated = await ruleRetriever(req, reqSignal);
                    if (updated?.context?.systemPrompt) {
                        const matches = updated.context.systemPrompt.match(/^- \[(R-[^\]]+)\]/gm) ?? [];
                        const signature = matches.join(",");
                        if (matches.length > 0 && signature !== lastInjectedRuleIds) {
                            lastInjectedRuleIds = signature;
                            metrics.rulesInjected = matches.length;
                            const ruleIds = matches.map((m) => m.replace(/^- \[/, "").replace(/\]$/, ""));
                            extraEvents.push({
                                type: "rule_injection",
                                timestamp: Date.now(),
                                rules: ruleIds,
                            });
                            config.onEvent?.({
                                type: "rule_injected",
                                turn: metrics.turns,
                                ruleIds,
                            });
                        }
                    }
                    return updated;
                }
                : undefined,
            prepareNextTurn: useCompaction
                ? async (lastTurn) => {
                    const res = await compactor(lastTurn);
                    if (res?.compaction?.didCompact) {
                        metrics.compactionEvents++;
                        extraEvents.push({
                            type: "compaction_event",
                            timestamp: Date.now(),
                            turn: metrics.turns,
                            stage: res.compaction.stage,
                            tokensBefore: res.compaction.tokensBefore,
                            tokensAfter: res.compaction.tokensAfter,
                        });
                        config.onEvent?.({
                            type: "compaction",
                            turn: metrics.turns,
                            stage: res.compaction.stage,
                            tokensBefore: res.compaction.tokensBefore,
                            tokensAfter: res.compaction.tokensAfter,
                        });
                    }
                    return res;
                }
                : undefined,
            finishTurn: async (lastTurn, turnSignal) => {
                if (metrics.turns >= maxTurns) {
                    hitMaxTurns = true;
                    return { action: "end" };
                }
                if (!useGuards) {
                    return undefined;
                }
                const res = await verificationGate(lastTurn, turnSignal);
                if (res?.action === "continue") {
                    metrics.verificationRetries++;
                }
                return res;
            },
        };
        const userMsg = {
            role: "user",
            content: promptText,
            timestamp: Date.now(),
        };
        try {
            const stream = agentLoop([userMsg], context, loopConfig, signal, activeStreamFn);
            let lastAssistant;
            for await (const event of stream) {
                if (event.type === "turn_start") {
                    metrics.turns++;
                    config.onEvent?.({ type: "turn_start", turn: metrics.turns, maxTurns });
                }
                else if (event.type === "tool_execution_start") {
                    metrics.toolCalls++;
                    extraEvents.push({
                        type: "tool_call",
                        timestamp: Date.now(),
                        toolCallId: event.toolCallId,
                        toolName: event.toolName,
                        args: event.args,
                    });
                    config.onEvent?.({
                        type: "tool_call",
                        turn: metrics.turns,
                        toolName: event.toolName,
                        argsSummary: summarizeToolArgs(event.toolName, event.args),
                    });
                }
                else if (event.type === "tool_execution_end") {
                    config.onEvent?.({
                        type: "tool_result",
                        turn: metrics.turns,
                        toolName: event.toolName,
                        isError: event.isError,
                        durationMs: event.durationMs ?? 0,
                    });
                }
                else if (event.type === "message_end" && event.message.role === "assistant") {
                    lastAssistant = event.message;
                    metrics.inputTokens += event.message.usage?.input ?? 0;
                    metrics.outputTokens += event.message.usage?.output ?? 0;
                    metrics.totalTokens += event.message.usage?.totalTokens ?? 0;
                    const text = event.message.content
                        .filter((b) => b.type === "text")
                        .map((b) => b.text)
                        .join("\n")
                        .trim();
                    if (text) {
                        config.onEvent?.({ type: "assistant_text", text });
                    }
                }
            }
            const finalMessages = await stream.result();
            if (lastAssistant?.stopReason === "error" || lastAssistant?.stopReason === "aborted") {
                metrics.outcome = "failure";
            }
            else if (hitMaxTurns ||
                (metrics.turns >= maxTurns && lastAssistant?.stopReason === "toolUse")) {
                metrics.outcome = "max_turns_reached";
            }
            else if (!verificationPassed) {
                metrics.outcome = "failure";
            }
            if (useMemory && !config.freezeMemory) {
                await episodeRecorder.finalize(metrics.outcome === "success" ? "success" : "failure", metrics.turns);
            }
            const durationMs = Date.now() - startedAt;
            let sessionPath;
            if (config.saveSession !== false) {
                sessionPath = await saveSessionTranscript(memoRootDir, {
                    prompt: promptText,
                    provider: config.provider,
                    model: config.model,
                    mode: config.mode,
                    sandbox: sandboxKind,
                    outcome: metrics.outcome,
                    turns: metrics.turns,
                    inputTokens: metrics.inputTokens,
                    outputTokens: metrics.outputTokens,
                    totalTokens: metrics.totalTokens,
                    loopBlocks: metrics.loopBlocks,
                    verificationRetries: metrics.verificationRetries,
                    rulesInjected: metrics.rulesInjected,
                    compactionEvents: metrics.compactionEvents,
                    toolCalls: metrics.toolCalls,
                    durationMs,
                }, finalMessages, extraEvents);
            }
            return {
                ...metrics,
                durationMs,
                messages: finalMessages,
                sessionPath,
            };
        }
        finally {
            await sandbox.dispose();
        }
    }
    return { sandbox, run };
}
//# sourceMappingURL=harness.js.map