import { observe } from "../memory/utility.js";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createTwoStageCompactor } from "../compaction/compactor.js";
import { agentLoop } from "./agent-loop.js";
import { defaultConvertToLlm, getDefaultRateLimiter } from "./llm-boundary.js";
import type {
	AgentContext,
	AgentLoopConfig,
	AgentMessage,
	AssistantMessage,
	JsonObject,
	StreamFn,
	TextContent,
	UserMessage,
} from "./types.js";
import { createLoopDetector } from "../guards/loop-detector.js";
import { createVerificationGate } from "../guards/verification-gate.js";
import { createEpisodeRecorder } from "../memory/episode-store.js";
import type { DistilledRule } from "../memory/types.js";
import { createRuleRetriever, matchesScope } from "../memory/retriever.js";
import { loadConversation, saveSessionTranscript, type SessionExtraEvent } from "../memory/session-store.js";
import { getProvider } from "../providers/registry.js";
import { DockerSandbox, LocalSandbox, type Sandbox } from "../sandbox/index.js";
import { createBashTool, createEditTool, createReadTool, createWriteTool } from "../tools/index.js";

export type HarnessMode = "baseline" | "guards" | "compaction" | "full";
export type HarnessProvider = "ollama" | "openai-compat" | "google" | "anthropic" | (string & {});
export type HarnessSandboxKind = "local" | "docker";

export type HarnessEvent =
	| { type: "turn_start"; turn: number; maxTurns: number }
	| { type: "tool_call"; turn: number; toolName: string; argsSummary: string }
	| { type: "tool_result"; turn: number; toolName: string; isError: boolean; durationMs: number }
	| { type: "loop_block"; turn: number; reason: string }
	| { type: "compaction"; turn: number; stage: 1 | 2 | null; tokensBefore: number; tokensAfter: number }
	| { type: "rule_injected"; turn: number; ruleIds: string[] }
	| { type: "assistant_text"; text: string };

export interface HarnessConfig {
	mode: HarnessMode;
	provider: HarnessProvider;
	model: string;
	sandbox?: HarnessSandboxKind;
	/** An injected executor for isolated evaluations. The harness disposes it after each run. */
	executor?: Sandbox;
	checksOnly?: boolean;
	requireTests?: boolean;
	dockerImage?: string;
	rootDir: string;
	contextBudget?: number;
	verifyCmd?: string;
	rpm?: number;
	maxTurns?: number;
	maxVerificationRetries?: number;
	parentId?: string;
	memoRootDir?: string;
	freezeMemory?: boolean;
	/** Trusted evaluator owns a frozen task snapshot and an independent outcome oracle. */
	compareRule?: (input: {
		ruleId: string;
		prompt: string;
		sessionPath: string;
	}) => Promise<{ withRule: boolean; withoutRule: boolean } | undefined>;
	repoStack?: string[];
	apiKey?: string;
	streamFn?: StreamFn;
	compactorStreamFn?: StreamFn;
	saveSession?: boolean;
	systemPrompt?: string;
	protectTests?: boolean;
	onEvent?: (event: HarnessEvent) => void;
}

export interface HarnessRunResult {
	verification: "verified" | "failed" | "unverified";
	outcome: "success" | "failure" | "max_turns_reached";
	turns: number;
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
	loopBlocks: number;
	verificationRetries: number;
	rulesInjected: number;
	compactionEvents: number;
	toolCalls: number;
	durationMs: number;
	messages: AgentMessage[];
	sessionPath?: string;
}

async function fileExists(targetPath: string): Promise<boolean> {
	try {
		await fs.access(targetPath);
		return true;
	} catch {
		return false;
	}
}

export async function detectRepoStack(rootDir: string): Promise<string[]> {
	const stack: string[] = [];
	if (await fileExists(path.join(rootDir, "package.json"))) stack.push("node");
	if (await fileExists(path.join(rootDir, "tsconfig.json"))) stack.push("typescript");
	if (
		(await fileExists(path.join(rootDir, "pyproject.toml"))) ||
		(await fileExists(path.join(rootDir, "requirements.txt")))
	) {
		stack.push("python");
	}
	if (await fileExists(path.join(rootDir, "Cargo.toml"))) stack.push("rust");
	return stack;
}

function createSandboxForConfig(config: HarnessConfig): Sandbox {
	const kind = config.sandbox ?? "local";
	if (kind === "docker") {
		return new DockerSandbox({
			rootDir: config.rootDir,
			image: config.dockerImage,
		});
	}
	return new LocalSandbox(config.rootDir);
}

function summarizeToolArgs(toolName: string, args: JsonObject): string {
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

export function getDefaultContextBudget(provider: string): number {
	const normalized = provider.trim().toLowerCase();
	return normalized === "ollama" ? 12_000 : 40_000;
}

export function createHarness(config: HarnessConfig): {
	readonly sandbox: Sandbox;
	run: (promptText: string, signal?: AbortSignal) => Promise<HarnessRunResult>;
} {
	const rootDir = path.resolve(config.rootDir);
	const memoRootDir = path.resolve(config.memoRootDir ?? rootDir);
	const contextBudget = config.contextBudget ?? getDefaultContextBudget(config.provider);
	const maxTurns = config.maxTurns ?? 25;
	const sandboxKind = config.executor?.kind ?? config.sandbox ?? "local";
	const sandbox = config.executor ?? createSandboxForConfig({ ...config, rootDir });

	const useGuards = config.mode !== "baseline";
	if (config.requireTests && !useGuards)
		throw Error("--require-tests requires guards, compaction or full mode");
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

	const activeStreamFn: StreamFn = config.streamFn ?? providerAdapter!.streamFn;
	const compactorStreamFn: StreamFn = config.compactorStreamFn ?? activeStreamFn;

	async function run(promptText: string, signal?: AbortSignal): Promise<HarnessRunResult> {
		const startedAt = Date.now();
		const repoStack = config.repoStack ?? (await detectRepoStack(rootDir));

		let verificationPassed = true;
		const check: { status: HarnessRunResult["verification"] } = { status: "unverified" };
		const loopDetector = createLoopDetector({ rootDir });
		const verificationGate = createVerificationGate({
			rootDir,
			sandbox,
			command: config.verifyCmd,
			requireTests: config.requireTests,
			onCheck: (ok) => {
				check.status = ok ? "verified" : "failed";
			},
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
			onUsage: (usage) => {
				metrics.inputTokens += usage.input;
				metrics.outputTokens += usage.output;
				metrics.totalTokens += usage.totalTokens;
			},
		});
		const episodeRecorder = createEpisodeRecorder({
			workspace: rootDir,
			rootDir: memoRootDir,
			taskPrompt: promptText,
		});
		const checkSignatures = new Map<string, string>();
		const exposures = new Map<string, string>();
		let activePaths: string[] = [];
		const opened = new Set<string>();
		const deferred = new Set<string>();
		let eligible: DistilledRule[] = [];
		let delivered: DistilledRule[] = [];
		function relativeFile(value: string) {
			const file = path.relative(rootDir, path.resolve(rootDir, value));
			if (file === ".." || file.startsWith(".." + path.sep) || path.isAbsolute(file)) return "";
			return file.split(path.sep).join("/");
		}
		const ruleRetriever = createRuleRetriever({
			activePaths: () => {
				if (deferred.size || opened.size) activePaths = [...deferred, ...opened];
				deferred.clear();
				opened.clear();
				return activePaths;
			},
			onSelection: (available, selected) => {
				eligible = available;
				delivered = selected;
			},
			onExposure: (dir, id) => exposures.set(dir, id),
			workspace: rootDir,
			onCheck: (event) => {
				const sig = JSON.stringify(event);
				if (checkSignatures.get(event.id) === sig) return;
				checkSignatures.set(event.id, sig);
				extraEvents.push({ type: "rule_check", turn: metrics.turns, timestamp: Date.now(), ...event });
			},
			rootDir: memoRootDir,
			repoStack,
			taskPrompt: promptText,
		});

		const metrics = {
			outcome: "success" as "success" | "failure" | "max_turns_reached",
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
		const extraEvents: SessionExtraEvent[] = [];
		let lastInjectedRuleIds = "";

		const shell = createBashTool(sandbox);
		const checkCommand = config.verifyCmd;
		const commandTools: AgentContext["tools"] = config.checksOnly
			? checkCommand
				? [
						{
							name: "check",
							description: "Run the configured verification command. No arbitrary commands are supported.",
							parameters: { type: "object", properties: {}, additionalProperties: false },
							executionMode: "sequential",
							execute: (id, _args, signal, onUpdate) =>
								shell.execute(id, { command: checkCommand }, signal, onUpdate),
						},
					]
				: []
			: [shell];
		const context: AgentContext = {
			systemPrompt:
				config.systemPrompt ??
				(config.checksOnly
					? "You are a coding agent. Use read, edit, write to solve the task. No shell is available. " +
						(checkCommand ? "The check tool runs the configured test." : "When complete, report the result.")
					: "You are a minimal coding agent. Use read, edit, write, and bash to solve tasks in the workspace.\nAll bash and file tools execute directly inside the repository root (`cwd`). Do not run `cd /testbed` or `cd /workspace`."),
			messages: [],
			tools: [createReadTool(sandbox), createWriteTool(sandbox), createEditTool(sandbox), ...commandTools],
		};

		const loopConfig: AgentLoopConfig = {
			model: { provider: config.provider, id: config.model },
			apiKey: resolvedApiKey,
			maxTurns,
			convertToLlm: defaultConvertToLlm,
			beforeToolCall: async (input, toolSignal) => {
				if (
					config.protectTests &&
					(input.toolCall.name === "edit" || input.toolCall.name === "write") &&
					typeof input.args.path === "string"
				) {
					const rel = path
						.relative(rootDir, path.resolve(rootDir, input.args.path))
						.split(path.sep)
						.join("/");
					if (rel === "test" || rel.startsWith("test/") || rel === "tests" || rel.startsWith("tests/")) {
						return {
							block: true,
							reason: "Modifying test files is blocked. Fix the implementation in lib/ instead.",
						};
					}
				}
				if (metrics.turns >= maxTurns) {
					hitMaxTurns = true;
					return {
						block: true,
						terminate: true,
						reason: `Max turns (${maxTurns}) reached.`,
					};
				}
				if (useMemory && ["edit", "write"].includes(input.toolCall.name) && typeof input.args.path === "string") {
					const file = relativeFile(input.args.path);
					const applies = (rule: DistilledRule) => matchesScope(rule, file);
					const relevant = eligible.filter(applies)
						.sort((a, b) => b.confidence - a.confidence)
						.slice(0, 3);
					if (file && relevant.some((rule) => !delivered.includes(rule))) {
						deferred.add(file);
						return { block: true, reason: "Review the scoped guidance in the next request before retrying this change." };
					}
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
			afterToolCall:
				useGuards || (useMemory && !config.freezeMemory)
					? async (input, toolSignal) => {
							if (useMemory && !input.isError && input.toolCall.name === "read" && typeof input.args.path === "string") {
								const file = relativeFile(input.args.path);
								if (file) opened.add(file);
							}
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
									turn: metrics.turns,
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

		const userMsg: UserMessage = {
			role: "user",
			content: promptText,
			timestamp: Date.now(),
		};

		try {
			if (config.parentId) {
				context.messages = await loadConversation(memoRootDir, config.parentId);
				if (useCompaction && context.messages.length) {
					const { elideStaleToolOutputs } = await import("../compaction/rule-elision.js");
					context.messages = elideStaleToolOutputs(context.messages).messages;
				}
			}
			const stream = agentLoop([userMsg], context, loopConfig, signal, activeStreamFn);
			let lastAssistant: AssistantMessage | undefined;

			for await (const event of stream) {
				if (event.type === "turn_start") {
					metrics.turns++;
					config.onEvent?.({ type: "turn_start", turn: metrics.turns, maxTurns });
				} else if (event.type === "tool_execution_start") {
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
				} else if (event.type === "tool_execution_end") {
					config.onEvent?.({
						type: "tool_result",
						turn: metrics.turns,
						toolName: event.toolName,
						isError: event.isError,
						durationMs: event.durationMs ?? 0,
					});
				} else if (event.type === "message_end" && event.message.role === "assistant") {
					lastAssistant = event.message;
					metrics.inputTokens += event.message.usage?.input ?? 0;
					metrics.outputTokens += event.message.usage?.output ?? 0;
					metrics.totalTokens += event.message.usage?.totalTokens ?? 0;
					const text = event.message.content
						.filter((b): b is TextContent => b.type === "text")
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
			} else if (hitMaxTurns || (metrics.turns >= maxTurns && lastAssistant?.stopReason === "toolUse")) {
				metrics.outcome = "max_turns_reached";
			} else if (!verificationPassed) {
				metrics.outcome = "failure";
			}

			if (useMemory && !config.freezeMemory) {
				await episodeRecorder.finalize(
					metrics.outcome === "success" ? "success" : "failure",
					metrics.turns,
					check.status,
				);
			}

			const durationMs = Date.now() - startedAt;
			let sessionPath: string | undefined;
			if (config.saveSession !== false) {
				sessionPath = await saveSessionTranscript(
					memoRootDir,
					{
						prompt: promptText,
						parentId: config.parentId,
						verification: check.status,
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
					},
					finalMessages,
					extraEvents,
				);
				if (!config.freezeMemory)
					for (const [dir, ruleId] of exposures) {
						let pair;
						if (
							exposures.size === 1 &&
							config.compareRule &&
							!config.parentId &&
							check.status !== "unverified" &&
							!signal?.aborted &&
							!hitMaxTurns
						) {
							try {
								pair = await config.compareRule({ ruleId, prompt: promptText, sessionPath });
							} catch {
								console.warn("Comparison unavailable. Leaving rule unrated.");
							}
						}
						await observe(dir, {
							id: sessionPath.slice(-14, -6),
							time: Date.now(),
							verification: check.status,
							pair,
						});
					}
			}

			return {
				...metrics,
				verification: check.status,
				durationMs,
				messages: finalMessages,
				sessionPath,
			};
		} finally {
			await sandbox.dispose();
		}
	}

	return { sandbox, run };
}
