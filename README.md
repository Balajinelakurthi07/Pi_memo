# Pi-Memo

A minimal, modular coding-agent harness featuring loop detection, verification-gated completion, two-stage context compaction, and cross-episode rule distillation.

## Architecture

```mermaid
flowchart TD
    CLI["src/cli.ts (CLI Entrypoint)"] --> Loop["src/core/agent-loop.ts"]
    Harbor["adapters/harbor/pi_memo_agent.py"] --> CLI
    HarborBridge["src/adapters/harbor-bridge.ts"] --> CLI

    subgraph Guards ["src/guards/"]
        LD["loop-detector.ts (beforeToolCall / afterToolCall)"]
        VG["verification-gate.ts (finishTurn)"]
    end

    subgraph Compaction ["src/compaction/"]
        C["compactor.ts (prepareNextTurn)"]
        RE["rule-elision.ts (Stage 1: Deterministic Elision)"]
        HS["handoff-summary.ts (Stage 2: Structured Handoff)"]
        C --> RE --> HS
    end

    subgraph Memory ["src/memory/"]
        ES["episode-store.ts (afterToolCall + finalize)"]
        PD["pattern-distiller.ts (--distill)"]
        RR["retriever.ts (prepareRequest)"]
        ES --> PD --> RR
    end

    Loop --> Guards
    Loop --> Compaction
    Loop --> Memory
```

## Quick Start

```bash
npm install
npm run build
export GEMINI_API_KEY="your-api-key"
```

### CLI Usage

Run the agent on a workspace:

```bash
npx tsx src/cli.ts --dir ./eval/fixtures/math-fix --prompt "Fix the bug in math.ts and verify with node math.test.mjs."
```

Or via the `pi-memo` binary (after `npm link` or `npm install -g .`):

```bash
pi-memo --dir ./my-repo --model gemini-2.5-flash --mode full --json
```

#### Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--prompt <text>` | *(positional)* | Task prompt for the agent |
| `--dir <path>` | `process.cwd()` | Target workspace directory |
| `--model <id>` | `gemini-2.5-flash` | Gemini model ID |
| `--context-budget <tokens>` | `32000` | Token budget for two-stage compaction |
| `--mode <full\|guards\|compaction\|baseline>` | `full` | Ablation mode controlling active harness layers |
| `--distill` | `false` | Distill rules from `.pi-memo/episodes.jsonl` without running the loop |
| `--verify-cmd <cmd>` | *(auto-detected)* | Override command for `VerificationGate` |
| `--json` | `false` | Emit structured JSON metrics at exit |

Offline rule distillation:

```bash
npx tsx src/cli.ts --dir ./my-repo --distill
```

## Harbor Adapter

`adapters/harbor/pi_memo_agent.py` implements `PiMemoAgent(BaseInstalledAgent)` for Harbor containers, installing Node.js and building `pi-memo`, while `src/adapters/harbor-bridge.ts` provides `saveSnapshot` and `loadSnapshot` for `.pi-memo/snapshot.json`.

```bash
harbor run -d <dataset-dir> -a adapters.harbor.pi_memo_agent:PiMemoAgent
```

## Verification & Ablation Results

Run the full build and verification suites:

```bash
npm test
```

Latest deterministic ablation output from `npx tsx eval/phase4-ablation.ts`:

| Mode | Pass Rate | Avg Turns | Total Tokens | Loop Blocks | Verification Retries | Rules Injected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 67% | 3.3 | 2080 | 0 | 0 | 0 |
| guards | 100% | 4.0 | 2320 | 1 | 1 | 0 |
| guards+compaction | 100% | 4.0 | 2320 | 1 | 1 | 0 |
| full | 100% | 4.0 | 2320 | 1 | 1 | 1 |

## Benchmark Results

### 3-Benchmark Orchestrator Summary (`--rpm 13`, `--n-concurrent 1`)

| Benchmark | Status | Split | Pass@1 (Baseline -> Full) | Avg Turns (Full) | Token Reduction | Loop Blocks | Verification Retries | Rules Applied |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Terminal-Bench 2.0 | Skipped (harbor CLI not found. Install with `pip install harbor` and ensure Docker Desktop is running.) | 10 train / 10 test | — | — | — | — | — | — |
| SWE-bench Lite | Skipped (harbor CLI not found. Install with `pip install harbor` and ensure Docker Desktop is running.) | 5 train / 10 test | — | — | — | — | — | — |
| Long-Horizon Multi-Repo (Local) | Completed (mocked) | 8 train / 8 test | 62.5% -> 100% | 3.13 | 3% | 0 | 2 | 1 |

### Split-Evaluation Protocol (`D_train` -> Distill `G_t` -> Frozen `D_test` + Cross-Stack Transfer)

| Configuration | Protocol | Pass@1 (%) | Avg Turns | Avg Input Tokens | Loop Blocks | Verification Retries | Rules Applied |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | D_test (no guards/memory) | 62.5% | 2.88 | 568 | 0 | 0 | 0 |
| Guards + Compaction | D_test (guards + 2-stage compaction) | 100% | 3.63 | 690 | 1 | 3 | 0 |
| Pi-Memo Full (In-Domain) | D_test (frozen G_t from D_train) | 100% | 3.13 | 551 | 0 | 2 | 1 |
| Pi-Memo Cross-Stack Transfer | D_test (cross-stack G_t transfer) | 100% | 3.13 | 551 | 0 | 2 | 1 |

### Sample Distilled Rules (`G_t` from `eval/artifacts/distilled-rules.md`)

```markdown
# Pi-Memo Learned Rules

## Rule R-01 (confidence: 0.92 | stack: any | sources: ep_1795896987473_1,ep_1795896987595_2,ep_1795896987720_3,ep_1795896987843_4,ep_1795896988034_5,ep_1795896988141_6,ep_1795896988247_7,ep_1795896988353_8)
- **Triggers:** dist, build, module
- **Diagnosis:** Compiled dist artifacts or missing build step causes module resolution errors on node test runs.
- **Rule:** Run `npm run build` before executing `node test.mjs` when dist/ artifacts are imported.
```

### Rate-Limit & Deployment Guide

- **Gemini Free-Tier Pacing**: All LLM calls (agent turns, Stage 2 compactor, pattern distiller) share a process-wide sliding-window `RateLimiter` in `src/core/llm-boundary.ts` defaulting to `13` RPM (`--rpm 13` / `GEMINI_RPM=13`) with exponential backoff + jitter (up to 5 retries on `429` / `503` respecting `Retry-After`) and `minimal` default thinking budget.
- **CLI Modes**: `--mode baseline | guards | compaction | full`, `--distill` (offline rule extraction), `--rpm <N>`, `--json`.
- **Harbor Benchmarks**: Install Harbor (`pip install harbor`) and start Docker Desktop, then run `npm run bench:all` (resumable via `eval/artifacts/checkpoint.json`).
