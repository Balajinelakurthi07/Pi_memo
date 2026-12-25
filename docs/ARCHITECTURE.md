# Pi-Memo Architecture

Pi-Memo is a minimal, composable coding-agent harness built in TypeScript. It wraps a streaming tool-calling loop with loop detection, verification-gated completion, two-stage context compaction, and closed-loop episodic rule distillation.

---

## 1. System Overview

```mermaid
flowchart TD
    CLI["src/cli.ts<br/>(main, parseArgs, createLiveEventLogger)"] --> Harness["src/core/harness.ts<br/>(createHarness, getDefaultContextBudget)"]
    CLI -->|distill subcommand| Distiller["src/memory/pattern-distiller.ts<br/>(distillRulesFromEpisodes)"]
    CLI -->|memory / history subcommands| Sessions["src/memory/session-store.ts<br/>(readMemorySummary, readSessionHistory)"]

    Bench["eval/benchmark-runner.ts<br/>(runBenchmarkSuite, runLocalTask)"] --> Harness
    Harbor["src/adapters/harbor-bridge.ts<br/>(saveSnapshot, loadSnapshot)"] --> Harness

    Harness --> Loop["src/core/agent-loop.ts<br/>(agentLoop, runLoop)"]
    Loop --> Boundary["src/core/llm-boundary.ts<br/>(streamAssistantResponse, RateLimiter, createRateLimitedStreamFn)"]
    Loop --> ToolRunner["src/core/tool-runner.ts<br/>(executeToolCalls)"]

    subgraph Providers ["src/providers/"]
        Reg["registry.ts<br/>(getProvider, listProviders)"]
        OAI["openai-compat.ts<br/>(createOpenAICompatAdapter)"]
        GGL["google.ts<br/>(googleProvider)"]
        ANT["anthropic.ts<br/>(anthropicProvider)"]
        Reg --> OAI
        Reg --> GGL
        Reg --> ANT
    end
    Harness --> Reg
    Boundary --> Reg

    subgraph Guards ["src/guards/"]
        LD["loop-detector.ts<br/>(createLoopDetector)"]
        VG["verification-gate.ts<br/>(createVerificationGate)"]
    end
    Harness --> Guards
    Loop --> Guards

    subgraph Compaction ["src/compaction/"]
        Comp["compactor.ts<br/>(createTwoStageCompactor)"]
        RE["rule-elision.ts<br/>(elideStaleToolOutputs)"]
        HS["handoff-summary.ts<br/>(runStructuredHandoff)"]
        Comp --> RE
        Comp --> HS
    end
    Harness --> Comp
    Loop --> Comp

    subgraph Memory ["src/memory/"]
        ES["episode-store.ts<br/>(createEpisodeRecorder)"]
        RR["retriever.ts<br/>(createRuleRetriever)"]
        Distiller
        Sessions
    end
    Harness --> Memory
    Loop --> Memory

    subgraph SandboxAndTools ["src/sandbox/ and src/tools/"]
        Tools["src/tools/index.ts<br/>(createReadTool, createWriteTool, createEditTool, createBashTool)"]
        LS["local-sandbox.ts<br/>(LocalSandbox)"]
        DS["docker-sandbox.ts<br/>(DockerSandbox)"]
        Tools --> LS
        Tools --> DS
    end
    Harness --> Tools
    ToolRunner --> Tools
    VG --> LS
    VG --> DS
```

---

## 2. Single-Turn Execution Sequence

```mermaid
sequenceDiagram
    actor User
    participant Harness as createHarness (src/core/harness.ts)
    participant Runner as runLoop (src/core/agent-loop.ts)
    participant Retriever as createRuleRetriever (src/memory/retriever.ts)
    participant LLM as Provider StreamFn (src/providers/)
    participant LD as createLoopDetector (src/guards/loop-detector.ts)
    participant Sandbox as LocalSandbox / DockerSandbox (src/sandbox/)
    participant ES as createEpisodeRecorder (src/memory/episode-store.ts)
    participant Compactor as createTwoStageCompactor (src/compaction/compactor.ts)
    participant VG as createVerificationGate (src/guards/verification-gate.ts)

    User->>Harness: run(promptText)
    Harness->>Runner: agentLoop([UserMessage], context, loopConfig)

    Note over Runner,Retriever: Step 1: Turn 1 Proactive Rule Injection
    Runner->>Retriever: prepareRequest({ context, model, thinkingLevel })
    Retriever->>Retriever: inspectEvidence per rule, then selectTopRules(repoStack, taskPrompt)
    Retriever-->>Runner: systemPrompt + Learned Workspace Rules

    Note over Runner,LLM: Step 2: LLM Boundary Call
    Runner->>LLM: streamAssistantResponse(activeContext, activeConfig)
    LLM-->>Runner: AssistantMessage (text + ToolCalls)

    Note over Runner,ES: Step 3: Guarded Tool Execution
    Runner->>LD: beforeToolCall({ toolCall, args })
    alt Redundant read at least 3 or identical repeat at least maxRepeats
        LD-->>Runner: { block: true, reason }
    else Allowed
        LD-->>Runner: undefined
        Runner->>Sandbox: readFile / writeFile / exec(cmd)
        Sandbox-->>Runner: ToolResultMessage (stdout/stderr, isError)
        Runner->>LD: afterToolCall({ toolCall, isError })
        Note over LD: Resets readStateByPath and recentCalls on successful edit/write
        Runner->>ES: afterToolCall({ toolCall, args, result, isError })
        Note over ES: Records failure to recovery transitions
    end

    Note over Runner,Compactor: Step 4: Turn 2+ Compaction and Reactive Retrieval
    Runner->>Compactor: prepareNextTurn(lastTurn)
    alt tokensBefore below 60% contextBudget
        Compactor-->>Runner: { compaction: { didCompact: false } }
    else tokensBefore at least 60% contextBudget
        Compactor->>Compactor: elideStaleToolOutputs (protects last 4 turns)
        opt Cooldown at least 5 turns AND over 80% budget AND Stage 1 over 70%
            Compactor->>LLM: runStructuredHandoff (CompactionStateSchema)
        end
        Compactor-->>Runner: updated context + { didCompact: true }
    end

    opt Next turn after isError toolResult
        Runner->>Retriever: prepareRequest(req)
        Retriever->>Retriever: selectReactiveRules(stderr, injectedRuleIds)
    end

    Note over Runner,VG: Step 5: Completion and Verification Gate
    Runner->>VG: finishTurn(lastTurn)
    alt stopReason === "error"
        VG-->>Runner: { action: "end" } (outcome = failure)
    else Trailing isError or unexecuted intent (e.g. ends with ":")
        VG-->>Runner: { action: "continue", messages: [retry prompt] }
    else verifyCmd configured / auto-detected
        VG->>Sandbox: exec(verifyCmd)
        alt exitCode !== 0
            VG-->>Runner: { action: "continue", messages: [failure tail] }
        else exitCode === 0
            VG-->>Runner: { action: "end" } (outcome = success)
        end
    end

    Harness->>Sandbox: dispose() in finally block
    Harness->>Harness: saveSessionTranscript(.pi-memo/sessions/{ts}-{id}.jsonl)
```

---

## 3. Which evidence survives?

```mermaid
flowchart TD
    Call[Failure and later successful action] --> Ep[Episode with action and dependency snapshot]
    Call --> Transcript[Session transcript]
    Ep --> Verified{Successful run with verification?}
    Verified -->|yes| Cluster[Cluster by stack and normalized error]
    Cluster -->|at least two episodes| Model[Generate candidate and validate schema]
    Model --> Match{Historical npm evidence still matches?}
    Match -->|yes or unscoped| Draft[candidates.md]
    Match -->|no| Skip[Discard candidate]
    Draft --> Review[Studio approval]
    Review --> Active[rules.md]
    Active --> Current{Recheck dependencies for each request}
    Current -->|eligible| Rank[Stack, keywords, confidence and tool errors]
    Current -->|changed or missing| Hold[Withhold from system prompt]
    Rank --> Request[Model request]
    Current --> Transcript
    Request --> Call
```

**Time of capture.** The harness records evidence immediately after a recovery tool returns. A later successful verification qualifies that episode for drafting. This does not establish causation. Concurrent filesystem changes can race capture and use.

**Time of drafting.** The CLI, auto-distiller and Studio call the distiller with `draft: true`. A cluster counts distinct episodes. For npm advice, it rechecks the proposed dependencies against recorded snapshots before counting their support. Removing the generator and re-running distillation should not promote historical fixes for a new implementation. For legacy programmatic callers, omitting `draft` is a direct-write experiment without the verified-only selection. The UI does not offer this shortcut.

**Time of use.** The retriever reads active Markdown and fingerprints from the working tree before each request. It follows npm calls, handles cycles, includes pre/post hooks and compares direct JavaScript files up to 512 KiB. Acorn removes the need to treat every comment edit as a changed program. Serialization drops positions and retains syntax including literal representations. Unparseable input falls back to a byte-sensitive text digest. Workspaces require review. Pytest targets under conventional test directories receive an existence check. Restoration of matching content permits retrieval again. Existing user or tool messages may still contain the historical advice. Withholding only removes the managed rule block.

**Time of exit.** The optional fixed check replaces the general shell tool with the configured test. The independent finish hook verifies the workspace after the model stops. In strict test mode a passing command must also have a recognized summary. If the turn limit comes first, a correct edit can remain unverified. The workflow study scores both events.

| Entry point | Purpose |
| --- | --- |
| [script-check.ts](../src/memory/script-check.ts) | Dependency discovery, fingerprints and eligibility |
| [instructions.ts](../src/memory/instructions.ts) | Compare current npm guidance with a Git revision |
| [path-audit.ts](../src/memory/path-audit.ts) | Check paths in one committed instruction file |
| [test-evidence.ts](../src/guards/test-evidence.ts) | Shared exit and test evidence check |
| [studio.ts](../src/studio.ts) | Loopback-only sessions, diff, review and activation |
| [evidence.mjs](../eval/evidence.mjs) | Runnable offline recovery, approval and mid-run removal test |
| [Evaluation](EVALUATION.md) | Measurement and limitations |

## 4. Module-by-Module Code Map

| File | Responsibility | Key Exports | Where to Start Reading |
| --- | --- | --- | --- |
| [src/cli.ts](../src/cli.ts) | CLI entrypoint (`audit`, `verify`, `chat`, `serve`, `run`, `distill`, `memory`, `history`), `.env` loader, live ANSI event logger | `main` (binary entrypoint) | `parseArgs`, `createLiveEventLogger`, `main` |
| [src/index.ts](../src/index.ts) | Standalone example runner for `eval/fixtures/math-fix` | — | `main` |
| [src/core/harness.ts](../src/core/harness.ts) | Composable harness factory wiring modes, sandbox lifecycle, event streaming, and session persistence | `createHarness`, `getDefaultContextBudget`, `detectRepoStack`, `HarnessConfig`, `HarnessEvent`, `HarnessRunResult` | `createHarness` and its inner `run` function |
| [src/core/agent-loop.ts](../src/core/agent-loop.ts) | Turn-based execution loop, `maxTurns` enforcement, hook orchestration | `agentLoop`, `agentLoopContinue`, `runAgentLoop`, `runAgentLoopContinue` | `runLoop` |
| [src/core/llm-boundary.ts](../src/core/llm-boundary.ts) | Sliding-window RPM rate limiter, retry/backoff for 429/503/transport errors, fast-fail on 4xx | `RateLimiter`, `getDefaultRateLimiter`, `createRateLimitedStreamFn`, `isRetryableTransportError`, `defaultConvertToLlm`, `streamAssistantResponse` | `RateLimiter.acquire` and `createRateLimitedStreamFn` |
| [src/core/tool-runner.ts](../src/core/tool-runner.ts) | Argument validation, sequential/parallel tool execution, `beforeToolCall`/`afterToolCall` hooks | `executeToolCalls`, `ExecutedToolBatch` | `executeToolCalls` and `prepareToolCall` |
| [src/core/event-stream.ts](../src/core/event-stream.ts) | Async-iterable FIFO event stream with `result()` promise | `EventStream` | `EventStream.push` and `[Symbol.asyncIterator]` |
| [src/core/schemas.ts](../src/core/schemas.ts) | Zod v4 structured output schemas and JSON Schema converter | `DistilledRuleSchema`, `CompactionStateSchema`, `toProviderJsonSchema`, `isGenericTriggerKeyword` | `DistilledRuleSchema` and `toProviderJsonSchema` |
| [src/core/types.ts](../src/core/types.ts) | Core message, tool, stream, and lifecycle hook types | `AgentLoopConfig`, `StreamFn`, `StreamOptions`, `AgentMessage`, `TurnSnapshot`, `CompactionTelemetry` | `StreamOptions` and `AgentLoopConfig` |
| [src/providers/types.ts](../src/providers/types.ts) | Unified provider adapter interface | `LLMProviderAdapter` | `LLMProviderAdapter` |
| [src/providers/registry.ts](../src/providers/registry.ts) | Provider lookup registry (`ollama`, `openai`, `openai-compat`, `groq`, `openrouter`, `google`, `anthropic`) | `getProvider`, `listProviders` | `providers` map and `getProvider` |
| [src/providers/openai-compat.ts](../src/providers/openai-compat.ts) | OpenAI-compatible + native Ollama `/api/chat` adapter with `json_schema` and transport retries | `createOpenAICompatAdapter`, `createOpenAICompatStreamFn` | `createOpenAICompatStreamFn` |
| [src/providers/google.ts](../src/providers/google.ts) | Rate-limited Gemini adapter mapping `responseSchema` to `responseMimeType` + `responseSchema` | `googleProvider` | `rawGoogleStreamFn` and `sanitizeGeminiSchema` |
| [src/providers/anthropic.ts](../src/providers/anthropic.ts) | Anthropic adapter reading `ANTHROPIC_API_KEY` | `anthropicProvider` | `anthropicStreamFn` |
| [src/providers/pi-ai-adapter.ts](../src/providers/pi-ai-adapter.ts) | Legacy `@mariozechner/pi-ai` wrapper | `piAiStreamFn` | `piAiStreamFn` |
| [src/providers/ollama-adapter.ts](../src/providers/ollama-adapter.ts) | Legacy standalone Ollama adapter (superseded by `openai-compat.ts`) | `ollamaStreamFn` | `ollamaStreamFn` |
| [src/guards/loop-detector.ts](../src/guards/loop-detector.ts) | Identical-call repetition guard and range-aware read-thrashing detector (`read` + `sed`/`cat`/`head`/`tail`) | `createLoopDetector`, `extractInspectedFiles`, `hasSignificantOverlap` | `createLoopDetector` and `recordReadAndCheckThrash` |
| [src/guards/verification-gate.ts](../src/guards/verification-gate.ts) | Catches premature stops on trailing errors or unexecuted intent; runs `verifyCmd` via `Sandbox` | `createVerificationGate`, `VerificationGateOptions` | `hasTrailingToolError`, `announcesUnexecutedNextStep`, `resolveCommand` |
| [src/compaction/compactor.ts](../src/compaction/compactor.ts) | Orchestrates Stage-1 elision (60% gate) and Stage-2 handoff (5-turn cooldown, 80%/70% hysteresis) | `createTwoStageCompactor`, `TwoStageCompactorOptions` | `createTwoStageCompactor` |
| [src/compaction/rule-elision.ts](../src/compaction/rule-elision.ts) | Deterministic Stage-1 pruning of superseded `read`s and long `bash`/`grep` logs | `elideStaleToolOutputs`, `ElisionOptions` | `elideStaleToolOutputs` |
| [src/compaction/handoff-summary.ts](../src/compaction/handoff-summary.ts) | Stage-2 LLM structured state compression validated with `CompactionStateSchema` | `runStructuredHandoff`, `estimateTokens`, `CompactionState` | `runStructuredHandoff` and `parseCompactionJson` |
| [src/memory/episode-store.ts](../src/memory/episode-store.ts) | Records failure -> recovery transitions and normalizes error signatures into `.pi-memo/episodes.jsonl` | `createEpisodeRecorder`, `normalizeErrorSignature` | `createEpisodeRecorder` and `normalizeErrorSignature` |
| [src/memory/pattern-distiller.ts](../src/memory/pattern-distiller.ts) | Clusters recurring errors by `(stack, normalizedErrorClass)` and distills Zod-validated rules | `distillRulesFromEpisodes`, `buildClusterKey`, `renderRulesMarkdown` | `buildClusterKey` and `distillRulesFromEpisodes` |
| [src/memory/retriever.ts](../src/memory/retriever.ts) | Turn-1 proactive retrieval and Turn-2+ reactive `stderr` keyword matching without duplication | `createRuleRetriever`, `parseRulesMarkdown`, `selectTopRules`, `selectReactiveRules` | `createRuleRetriever` and `selectReactiveRules` |
| [src/memory/session-store.ts](../src/memory/session-store.ts) | Persists and reads `.pi-memo/sessions/<timestamp>-<id>.jsonl` trajectories and memory summaries | `saveSessionTranscript`, `readMemorySummary`, `readSessionHistory` | `saveSessionTranscript` |
| [src/memory/types.ts](../src/memory/types.ts) | Episodic memory and distilled rule interfaces | `FailureTransition`, `EpisodeEntry`, `DistilledRule` | `EpisodeEntry` and `DistilledRule` |
| [src/sandbox/types.ts](../src/sandbox/types.ts) | Sandbox abstraction interface | `Sandbox`, `SandboxExecResult` | `Sandbox` |
| [src/sandbox/local-sandbox.ts](../src/sandbox/local-sandbox.ts) | Local workspace sandbox with path-jail enforcement and destructive command blocking | `LocalSandbox`, `resolveContainedPath`, `assertSafeCommand` | `resolveContainedPath`, `assertSafeCommand`, `LocalSandbox.exec` |
| [src/sandbox/docker-sandbox.ts](../src/sandbox/docker-sandbox.ts) | Detached `--network none` Docker container sandbox with `docker exec` and `dispose()` cleanup | `DockerSandbox`, `DockerSandboxOptions` | `ensureContainer`, `DockerSandbox.exec`, `dispose` |
| [src/sandbox/index.ts](../src/sandbox/index.ts) | Barrel exports for sandbox implementations | `LocalSandbox`, `DockerSandbox`, `Sandbox` | Top of file |
| [src/tools/read.ts](../src/tools/read.ts) | Line-numbered file reader (`offset`, `limit`) backed by `Sandbox.readFile` | `createReadTool` | `createReadTool` |
| [src/tools/write.ts](../src/tools/write.ts) | File creator/overwriter backed by `Sandbox.writeFile` | `createWriteTool` | `createWriteTool` |
| [src/tools/edit.ts](../src/tools/edit.ts) | Exact unique substring replacement; rejects no-op edits (`oldText === newText`) | `createEditTool` | `createEditTool` |
| [src/tools/bash.ts](../src/tools/bash.ts) | Shell execution via `Sandbox.exec` with 20%/80% head+tail truncation at `16_000` chars | `createBashTool`, `truncateHeadTail` | `truncateHeadTail` and `createBashTool` |
| [src/tools/index.ts](../src/tools/index.ts) | Barrel exports for agent tools | `createReadTool`, `createWriteTool`, `createEditTool`, `createBashTool` | Top of file |
| [src/adapters/harbor-bridge.ts](../src/adapters/harbor-bridge.ts) | Saves/loads `.pi-memo/snapshot.json` for Harbor container runs | `saveSnapshot`, `loadSnapshot` | `saveSnapshot` |
| [eval/benchmark-runner.ts](../eval/benchmark-runner.ts) | Split `D_train` -> `D_test` + cross-stack benchmark runner wired to `createHarness` | `runBenchmarkSuite`, `formatBenchmarkTable`, `BenchmarkSuite`, `SuiteReport` | `runLocalTask` and `runBenchmarkSuite` |
| [eval/run-all-benchmarks.ts](../eval/run-all-benchmarks.ts) | Multi-suite orchestrator (`local`, `terminal-bench`, `swebench-lite`) with checkpointing & README updates | — | `main` |
| [eval/architecture-upgrades-test.ts](../eval/architecture-upgrades-test.ts) | Unit tests for Sandbox, Provider Registry, Zod schemas, clustering/retrieval, guards, compaction, and `createHarness` | — | `main` |
| [eval/rate-limiter-test.ts](../eval/rate-limiter-test.ts) | Unit tests for `RateLimiter`, 429/503 retries, 404 fast-fail, and `VerificationGate` error exit | — | `main` |
| [eval/phase2-verify.ts](../eval/phase2-verify.ts) | Milestone 2 verification (`LoopDetector`, `VerificationGate`, Stage 1 & Stage 2 compaction) | — | `testLoopDetector` through `testStage2StructuredHandoff` |
| [eval/phase3-verify.ts](../eval/phase3-verify.ts) | Milestone 3 verification (`EpisodeStore`, `PatternDistiller`, `RuleRetriever`) | — | `runPhase3Test` |
| [eval/phase4-ablation.ts](../eval/phase4-ablation.ts) | Deterministic 4-mode ablation (`baseline`, `guards`, `guards+compaction`, `full`) + forced compaction | — | `runScenario` |

---

## 5. Design Tradeoffs

### 100% Local, File-Based Storage (`.pi-memo/`)
All persistent state lives in plain-text files inside the workspace (`.pi-memo/episodes.jsonl`, `.pi-memo/rules.md`, and `.pi-memo/sessions/<timestamp>-<id>.jsonl`).
- **Why:** Zero external database dependencies, trivial `git`/container portability, and human-auditable rules (`rules.md` can be inspected, edited, or deleted directly).
- **Tradeoff:** Retrieval uses lightweight stack + keyword scoring (`selectTopRules` / `selectReactiveRules`) rather than vector embeddings, which trades semantic fuzzy recall for deterministic, zero-latency matching.

### Stage-1 Compaction Gated at 60% of `contextBudget`
`createTwoStageCompactor` skips `elideStaleToolOutputs` completely until `estimateTokens(messages) >= contextBudget * 0.60`, and defaults `contextBudget` to `40_000` for cloud providers (`12_000` for local `ollama`). Stage-2 LLM handoff adds a 5-turn cooldown, `80%` trigger / `70%` recovery hysteresis, and a `10%` minimum token-reduction check.
- **Why:** Mutating earlier messages on every turn invalidates cloud provider prompt-cache prefixes (e.g., Gemini/Anthropic), increasing both latency and cost. Holding off until 60% keeps the prefix byte-identical during normal runs while still protecting small 16k local context windows.
- **Tradeoff:** Earlier stale reads remain in context until the 60% threshold is crossed, assuming the provider window can comfortably hold `0.6 * contextBudget` tokens.

### `LocalSandbox` vs. `DockerSandbox` Isolation Boundary
- **`LocalSandbox`** checks lexical `rootDir` containment for file tools (`resolveContainedPath` rejects `../` and absolute escapes) and blocks destructive command patterns (`rm -rf /`, `mkfs`, `sudo`, fork bombs) via `assertSafeCommand`, while running directly on the host OS. It is fast and zero-setup, but relies on regex command filtering rather than OS-level isolation.
- **`DockerSandbox`** launches a detached `--network none` container bind-mounted to `rootDir:/workspace`, executes commands via `docker exec`, and removes the container in `dispose()`. It provides strong filesystem and network isolation at the cost of Docker startup overhead.
