# Pi-Memo

**When should a coding agent forget a fix?** A TypeScript coding-agent harness that learns verified fixes across sessions, checks whether each rule still matches the repo before every request, and audits stale `AGENTS.md` / `CLAUDE.md` / `rules.md` paths with zero LLM calls.

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-passing-2F5E41?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-1D211D?style=flat-square)
![GitHub CLI Extension](https://img.shields.io/badge/gh-pi--memo-181717?style=flat-square&logo=github)
![Claude Code Plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757?style=flat-square)

[Watch the 49s demo](https://raw.githubusercontent.com/Balajinelakurthi07/Pi_memo/main/web/public/pi-memo.mp4) · [Architecture](#architecture) · [Verified Evidence](#verified-public-repo-evidence) · [Quick Start](#quick-start--usage) · [Hardened Guards](#hardened-runtime-guards) · [Project Structure](#repository-layout)

[![Pi-Memo Studio reviewing an invoice rule](docs/feedback.jpg)](https://raw.githubusercontent.com/Balajinelakurthi07/Pi_memo/main/web/public/pi-memo.mp4)

*Scripted demo using real file edits, local checks, and Studio rule ratings—no cloud account required.*

## Two Product Flows (At a Glance)

| Flow | What It Does | Key Guarantees |
| --- | --- | --- |
| **Flow 1 — Closed-Loop Memory Harness** | Runs a sandboxed coding loop (`read`, `write`, `edit`, `bash`) with context compaction, per-request rule checks, finish-only verification, episode distillation (`minOccurrences: 2`, human review), and ratings that retire harmful rules. | Local-first JSONL/Markdown storage; `scriptSnapshot` + AST fingerprints prevent stale reuse; no rule is promoted from a single run or unverified failure. |
| **Flow 2 — Standalone Instruction & Rule Audit** | Deterministic checks (**0 LLM calls** in the engine) that work without switching agents: `--paths` for `AGENTS.md`/`CLAUDE.md` (CLI checks committed `HEAD`; Chrome extension checks a local folder), `--rules` for script/file dependency drift on `rules.md`/`rules.yaml`, and `--shell-file` for static syntax checks. | Exposed via `gh pi-memo`, Claude Code (`/pi-memo:audit-rules`, where Claude invokes the CLI), GitHub Action, Chrome extension, and MCP server (path check + rule lookup). Read-only output (`Exit 0` clean, `Exit 1` review needed, `Exit 2` tool error); never auto-edits docs. |

## Architecture

### Flow 1: Closed-Loop Memory Harness

[![Pi-Memo Flow 1 closed-loop memory harness architecture](flow1_harness.png)](flow1_harness.png)

[Open diagram at full size](flow1_harness.png) · [Detailed architecture notes](docs/ARCHITECTURE.md)

### Flow 2: Standalone Audit & Multi-Surface Checks

[![Pi-Memo Flow 2 standalone instruction and rule audit architecture](cli_flow2.png)](cli_flow2.png)

[Open diagram at full size](cli_flow2.png) · [Audit reproduction guide](eval/rule-audit/README.md)

### Component-to-Code Map

| Component | Source Path | Responsibility |
| --- | --- | --- |
| **CLI Entry** | [`src/cli.ts`](src/cli.ts) | Commands: `run`, `chat`, `serve`, `distill`, `audit`, `verify`, `memory`, `history` |
| **Harness Orchestrator** | [`src/core/harness.ts`](src/core/harness.ts) | Wires modes (`baseline`, `guards`, `compaction`, `full`), guards, compactor, memory, sandbox, and `onEvent` streaming |
| **Agent Loop & Compaction** | [`src/core/agent-loop.ts`](src/core/agent-loop.ts), [`src/compaction/compactor.ts`](src/compaction/compactor.ts) | Turn loop, Stage-1 deterministic elision (gated at 60% budget), Stage-2 Zod handoff (>80%, 5-turn cooldown) |
| **Provider Layer** | [`src/providers/registry.ts`](src/providers/registry.ts), [`src/providers/openai-compat.ts`](src/providers/openai-compat.ts), [`src/providers/google.ts`](src/providers/google.ts), [`src/providers/anthropic.ts`](src/providers/anthropic.ts) | Pluggable adapters (`ollama`, `openai-compat`, `groq`, `openrouter`, `google`, `anthropic`) with `RateLimiter` and `429`/`502`/`503` backoff |
| **Tools & Sandboxes** | [`src/tools/`](src/tools/), [`src/sandbox/local-sandbox.ts`](src/sandbox/local-sandbox.ts), [`src/sandbox/docker-sandbox.ts`](src/sandbox/docker-sandbox.ts) | `read`, `write`, `edit` (rejects no-op), `bash` (20%/80% head+tail truncation) inside path-jailed local or `--network none` Docker sandbox (`bash -o pipefail -c`) |
| **Guards & Verification Gate** | [`src/guards/loop-detector.ts`](src/guards/loop-detector.ts), [`src/guards/verification-gate.ts`](src/guards/verification-gate.ts), [`src/guards/test-evidence.ts`](src/guards/test-evidence.ts) | Range-aware read-thrashing check, upfront `.git`-less block, edit-oscillation cap, `protectTests`, and finish-only verification |
| **Episodes, Distillation & Ratings** | [`src/memory/episode-store.ts`](src/memory/episode-store.ts), [`src/memory/pattern-distiller.ts`](src/memory/pattern-distiller.ts), [`src/memory/utility.ts`](src/memory/utility.ts) | Records `failure → recovery` transitions (ignoring read-only `bash`), clusters recurring recoveries (`minOccurrences: 2`), drafts to `.pi-memo/candidates.md`, and retires rules after 2 net harms |
| **Rule Retrieval & Fingerprints** | [`src/memory/retriever.ts`](src/memory/retriever.ts), [`src/memory/script-check.ts`](src/memory/script-check.ts), [`src/memory/rule-file.ts`](src/memory/rule-file.ts) | Proactive Turn-1 injection for verified `scriptSnapshot` rules, reactive error matching, AST/script hash rechecking, and Markdown/YAML parsing |
| **Standalone Audit Engine** | [`src/audit.ts`](src/audit.ts), [`src/memory/path-audit.ts`](src/memory/path-audit.ts), [`src/memory/instructions.ts`](src/memory/instructions.ts) | Deterministic `--paths`, `--rules`, and `--shell-file` checks with zero LLM calls |
| **Audit Surfaces** | [`adapters/gh-pi-memo/gh-pi-memo`](adapters/gh-pi-memo/gh-pi-memo), [`.claude-plugin/plugin.json`](.claude-plugin/plugin.json), [`commands/audit-rules.md`](commands/audit-rules.md), [`adapters/action.mjs`](adapters/action.mjs), [`adapters/chrome/`](adapters/chrome/), [`adapters/agent/server.mjs`](adapters/agent/server.mjs) | `gh pi-memo`, Claude Code `/pi-memo:audit-rules`, GitHub Action, Chrome extension, and MCP server |

### 4-Step Walkthrough

1. **Live coding loop & guards:** [`src/cli.ts`](src/cli.ts) calls [`createHarness()`](src/core/harness.ts) which runs [`agentLoop()`](src/core/agent-loop.ts) with [`createTwoStageCompactor()`](src/compaction/compactor.ts). Every model request goes through the provider registry with `RateLimiter` pacing and `429` retry/backoff. Before executing `read`/`write`/`edit`/`bash`, [`loop-detector.ts`](src/guards/loop-detector.ts) and harness hooks check for loops, missing `.git`, and `protectTests`. Commands execute inside [`LocalSandbox`](src/sandbox/local-sandbox.ts) or [`DockerSandbox`](src/sandbox/docker-sandbox.ts) via `bash -o pipefail -c`. [`verification-gate.ts`](src/guards/verification-gate.ts) runs only when the model tries to finish (never on API errors).
2. **Episodes, distillation & retirement:** [`episode-store.ts`](src/memory/episode-store.ts) watches tool results for `failure → recovery` transitions (excluding purely read-only commands) and attaches the final run outcome. [`pattern-distiller.ts`](src/memory/pattern-distiller.ts) clusters recurring recoveries across `>= 2` verified episodes, rejects truncated or read-only prescriptions, preserves `scriptSnapshot`/`fileSnapshot` evidence, and writes drafts to `.pi-memo/candidates.md` for human approval into `.pi-memo/rules.md`. [`utility.ts`](src/memory/utility.ts) scores reviewed outcomes with `2 × (helpful + 1) / (helpful + harmful + 2)` and retires rules after 2 net harms.
3. **Verified per-request reuse:** Before every model request, [`retriever.ts`](src/memory/retriever.ts) rechecks each active rule's `scriptSnapshot` and Acorn AST `fileSnapshot` against the workspace. Verified repo-script rules are injected proactively on Turn 1; other rules match scoped paths, reactive tool errors, or task keywords (up to 3 active rules per request). If a dependency drifts or disappears, the rule is withheld immediately and logged.
4. **Standalone audit without switching agents:** All surfaces reuse the deterministic audit logic in [`src/audit.ts`](src/audit.ts) and exit `0` (clean), `1` (review needed: missing path or drift), or `2` (tool/input error) with read-only output:
   - **`gh pi-memo`** ([`adapters/gh-pi-memo/`](adapters/gh-pi-memo/)) — audits committed `HEAD` via `--paths`, `--rules`, or `--shell-file`.
   - **Claude Code plugin** ([`.claude-plugin/plugin.json`](.claude-plugin/plugin.json), [`commands/audit-rules.md`](commands/audit-rules.md)) — `/pi-memo:audit-rules` invokes `gh pi-memo` (falling back to `pi-memo audit`).
   - **GitHub Action** ([`adapters/action.mjs`](adapters/action.mjs)) — CI path/rule gate.
   - **Chrome Extension** ([`adapters/chrome/`](adapters/chrome/)) — inspects a local folder directly in the browser.
   - **MCP Server** ([`adapters/agent/server.mjs`](adapters/agent/server.mjs)) — exposes path checking and approved rule lookup to any MCP-compatible agent.

## Verified Public-Repo Evidence

### 1. Cross-Session Memory Transfer (Qualifying Public Repo)

On `markedjs/marked` (`nvidia/nemotron-3.5-super-vl-120b-a12b`, `maxTurns=25`, `protectTests=true`), rule `R-01` (*"Run `npm run build:esbuild` before tests to regenerate stale dist ESM build artifacts."*) was distilled organically from 3 earlier passing commits (`c06a55b`, `98ebb9f`, `78d948c`; `510,223` learning tokens, `minOccurrences: 2`, with `esbuild.config.js` and `build:esbuild` fingerprints) and proactively injected on Turn 1 of held-out commit [`23b1706`](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) (`src/Renderer.ts`):

| Repository | Held-Out Commit | `NoRules` (0 rules) | `WithRules` (`R-01` @ T1) | Turn Δ | Token Δ% | Training Tokens | Break-Even |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| `markedjs/marked` | [`23b1706`](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) | **PASS** (18 turns, 91,847 tokens) | **PASS** (**13 turns, 50,717 tokens**) | **`-5`** | **`-44.8%`** | 510,223 | **13 tasks** |

> **Honest scope note:** This is trace-backed evidence for a single recurring repo-workflow case (`markedjs/marked` `23b1706`), not a universal savings guarantee. Raw artifacts are in [`eval/artifacts/marked-empty-code-block.json`](eval/artifacts/marked-empty-code-block.json). All 6 public-repo runs—including precision-gated `uuidjs/uuid` and `ajv-validator/ajv-formats` where no rule was injected, plus rate-limited or timed-out runs—are logged honestly in [`eval/real-repos/results.md`](eval/real-repos/results.md).

### 2. Standalone Instruction & Rule Audit (2 Public Repos)

| Public Repo | Pinned Commit | Audited File | Stale Reference Flagged | Suggested Live Path(s) |
| --- | --- | --- | --- | --- |
| [`ZJU-PL/pyflow`](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28) | `0128cfd` | `AGENTS.md` (L28) | `tests/ifds` | `tests/analysis/ifds`, `tests/checker/ifds`, `src/pyflow/analysis/ifds` |
| [`replicate/cog`](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/AGENTS.md#L317) | `ee8ae12` | `AGENTS.md` (L317) | `python/cog/base_predictor.py` | `python/cog/predictor.py` |

See [`eval/rule-audit/README.md`](eval/rule-audit/README.md) and [`eval/artifacts/rule-file-audit.json`](eval/artifacts/rule-file-audit.json) for reproduction steps and full JSON outputs.

## Quick Start & Usage

### `gh pi-memo` (GitHub CLI Extension)

```sh
gh extension install https://github.com/Balajinelakurthi07/Pi_memo
gh pi-memo --dir . --instructions AGENTS.md --paths --json
gh pi-memo --dir . --rules .pi-memo/rules.md --json
gh pi-memo --dir . --shell-file scripts/install.sh --json
```

### Claude Code Plugin

```sh
claude --plugin-dir /path/to/Pi_memo
# Inside Claude Code:
/pi-memo:audit-rules AGENTS.md
```

### Pi-Memo Harness (Local Build & Tests)

Requires Node.js `22.13+`, npm, Git, and a POSIX shell.

```sh
npm install
npm run build
npm test
```

Run against a local repo (with Ollama, Gemini, OpenAI-compatible, or Anthropic):

```sh
node dist/cli.js run --dir /path/to/repo --mode full --provider ollama --model qwen3.5:9b \
  --sandbox local --prompt "Fix the failing test without modifying test files."
node dist/cli.js distill --dir /path/to/repo --provider ollama --model qwen3.5:9b
node dist/cli.js memory --dir /path/to/repo
node dist/cli.js history --dir /path/to/repo
```

## Hardened Runtime Guards

- **`bash -o pipefail -c`** in [`LocalSandbox`](src/sandbox/local-sandbox.ts) and [`DockerSandbox`](src/sandbox/docker-sandbox.ts) so piped test commands (`node --test ... | tail -20`) never mask non-zero exit codes.
- **Upfront `.git`-less blocker** in [`loop-detector.ts`](src/guards/loop-detector.ts) blocks `git` commands (including masked `2>/dev/null; echo` variants) immediately when no `.git` directory exists.
- **Range-aware read-thrashing & edit-oscillation guards** allow non-overlapping pagination of large files while blocking repeated overlapping reads and stagnant edit loops.
- **`protectTests` mode** deterministically blocks agent edits targeting test files during benchmark evaluations.
- **`RateLimiter` + `429`/`502`/`503` backoff** in [`openai-compat.ts`](src/providers/openai-compat.ts) and [`google.ts`](src/providers/google.ts) respects `PI_MEMO_RPM` and `Retry-After` headers.

## Repository Layout

```text
Pi_memo/
├── .claude-plugin/          # Claude Code plugin manifest (plugin.json, marketplace.json)
├── commands/                # Slash commands (/pi-memo:audit-rules)
├── adapters/
│   ├── gh-pi-memo/          # GitHub CLI extension adapter
│   ├── action.mjs           # GitHub Action path/rule gate
│   ├── chrome/              # Chrome extension (local-folder instruction audit)
│   ├── agent/               # MCP server (path check + rule lookup)
│   └── harbor/              # Harbor evaluation bridge
├── src/
│   ├── cli.ts               # Installable CLI entry point
│   ├── audit.ts             # Standalone deterministic audit engine (0 LLM calls)
│   ├── studio.ts            # Local Studio review server
│   ├── core/                # harness, agent-loop, llm-boundary, schemas, types
│   ├── compaction/          # Two-stage cache-aware compactor & handoff summary
│   ├── guards/              # loop-detector, verification-gate, test-evidence
│   ├── memory/              # episode-store, pattern-distiller, retriever, script-check, utility
│   ├── providers/           # google, openai-compat, anthropic, ollama, registry
│   ├── sandbox/             # local-sandbox & docker-sandbox (pipefail)
│   └── tools/               # read, write, edit, bash
├── eval/
│   ├── artifacts/           # Raw JSON outputs (marked, pyflow, cog, uuid, acorn, yaml, minimatch)
│   ├── real-repos/          # Full honest multi-repo log (results.md)
│   ├── rule-audit/          # Pyflow & Cog reproduction runner
│   └── architecture-upgrades-test.ts
├── docs/                    # ARCHITECTURE.md, EVALUATION.md, media
├── web/                     # Interactive Vite + React Studio / demo
├── flow1_harness.png        # Flow 1 diagram (closed-loop memory harness)
└── cli_flow2.png            # Flow 2 diagram (standalone audit & multi-surface checks)
```

## License

MIT · Built by [Balaji Nelakurthi](https://github.com/Balajinelakurthi07).
