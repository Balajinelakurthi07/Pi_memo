# Pi-Memo

**When should a coding agent forget a fix?**

Pi-Memo is a TypeScript coding-agent harness that remembers fixes across sessions and retires harmful advice. It checks whether a lesson still applies before every request, then uses reviewed outcomes or controlled comparisons to adjust its ranking.

**[Watch the 49-second demo](https://raw.githubusercontent.com/Balajinelakurthi07/Pi_memo/main/web/public/pi-memo.mp4)** · [Architecture](docs/ARCHITECTURE.md) · [Evidence and limitations](docs/EVALUATION.md)

[![Pi-Memo Studio reviewing an invoice rule](docs/feedback.jpg)](https://raw.githubusercontent.com/Balajinelakurthi07/Pi_memo/main/web/public/pi-memo.mp4)

The demo uses scripted model replies, real file edits, local checks and Studio ratings. No cloud account is required.

A concrete example comes from [Pyflow’s historical AGENTS.md, line 28](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28). Its test command names `tests/ifds`. That directory had moved to `tests/analysis/ifds`. A shell pipeline can hide that failure and make an empty test run look successful. Pi-Memo can flag the missing path before a run and require evidence of passing tests at the end.

## Try it in two minutes

Use Node 22.13+ with npm, Git and a POSIX shell. Run from this checkout.

```sh
npm ci
npm run demo
npm --prefix web ci
npm --prefix web run dev
```

Run `npm run demo:html` after installing web dependencies for a portable `web/dist/Pi-Memo.html` that opens offline.

The demo runs real fixture commands with scripted model replies in temporary directories. Look for `matched → format-only → changed → matched`. The same rule is reused, withheld, then restored when its evidence matches again. A second demo shows why exit status alone can be misleading. No API key or model is needed.

Open the Vite URL. **See a false pass** replays the pytest example. **Explore the results** compares recorded model answers. **Explore sessions** shows a rule changing between requests and opens saved Pi-Memo transcripts.

## Try the feedback loop without a model

```sh
npm run build && npm --prefix web run build
fixture=$(node eval/utility.mjs --studio)
node dist/cli.js serve --dir "$fixture" --provider ollama --model qwen3.5:9b
```

Open the private URL printed by the CLI and choose **Rules**. This temporary workspace includes three scripted sessions with real invoice checks. Click a session ID to inspect it. Rate the two stale-cache failures **Harmful**. The first rating reduces ranking weight to 0.67×. The second retires the rule. Run `node dist/cli.js audit --dir "$fixture" --json` in a shell where fixture is defined to inspect the decision. Restore starts a new cycle. The previous evidence remains on disk. No model is needed to inspect and rate the fixture. New chats require a configured model.

### How a rule earns its place

- **Observe.** Full mode records a rule once per saved session where it entered the prompt. A passing check alone earns no credit. A failed check alone assigns no blame.
- **Measure.** Reviewers can rate a session helpful, harmful or uncertain. An optional trusted evaluator can provide paired task outcomes. Only a win with advice earns credit. A loss with advice counts as harm. Ties remain uncertain. A human correction replaces the session’s earlier vote.
- **Rank.** Multiply the retrieval score by `2 × (helpful + 1) / (helpful + harmful + 2)`. Open and uncertain results have no weight. This is a smoothed ranking heuristic, not a probability of correctness.
- **Retire.** One net harm marks a rule for review. Two net harms exclude it from prompt injection. These are initial policy choices, pending live validation. A corrected vote can change that decision. Restoring a rule never overrides missing or changed dependencies.
- **Keep provenance.** Evidence in `.pi-memo/utility/` is keyed by the parsed rule version and review cycle. Changing the rule starts separate evidence. Frozen benchmark runs never write ratings.

For controlled experiments pass `compareRule` to `createHarness`. The callback receives `ruleId`, `prompt` and `sessionPath`. Return `{withRule: boolean, withoutRule: boolean}` using an independent scorer and identical initial state, or return undefined when no valid comparison exists. Pi-Memo calls it only on fresh, saved single-rule runs with a verification result, outside the turn limit and abort paths. It does not silently rerun potentially destructive tasks. See [the deterministic integration test](eval/utility.mjs). Ordinary Studio sessions use human feedback.

## Audit an existing repository

```sh
repo=/path/to/checkout
node dist/cli.js audit --dir "$repo" --instructions AGENTS.md --paths --base HEAD
node dist/cli.js audit --dir "$repo" --instructions AGENTS.md --base HEAD
node dist/cli.js audit --dir "$repo" --json
```

* **Paths** reads the committed document and Git tree at the same revision. It checks literal paths in code spans and fences under known root directories. Suggestions are candidates for review. Generated files and examples can be flagged.
* **npm instructions** compares the current document’s literal npm run references and working-tree dependencies to a revision. Use a merge base or older tag for historical changes. This mode needs a root package.json in both versions.
* **Rules** reads the active `.pi-memo/rules.md` in the target checkout. All modes accept `--json`. An audit exits 1 when review is required. An empty set of matches provides no coverage.

No audit runs a command from the target’s Markdown or installs its packages. [Reproduce the five public examples](docs/EVALUATION.md).

### Audit a rules file

```sh
pi-memo audit --dir /path/to/checkout --rules /path/to/rules.yaml --json
```

The CLI accepts Pi-Memo Markdown and YAML. In YAML, use a top-level
`rules` list. Each entry needs an `id` and a `prescription`. Add
`requiredPaths` for literal repository-relative paths the instruction
depends on. Existing Pi-Memo script and file fingerprints are also
supported. A missing dependency marks the rule for review and exits 1.
A path that exists is evidence that the reference resolves. It still
takes review to confirm the instruction is useful.

The audit caught a missing test directory in Pyflow and a missing
predictor file in Cog at pinned revisions. See the
[reproduction and findings](eval/rule-audit/README.md) and the
[GitHub CLI adapter](adapters/gh-pi-memo/README.md).

For a committed shell script, run `gh pi-memo --dir /path/to/checkout --shell-file agent.sh --json`. The command uses the host shell parser to check syntax without running the script.

## Catch an empty test run

In a trusted checkout, this standalone command runs the same verification check as the agent. It does not call a model. On an empty Node project the shell returns 0 while Pi-Memo returns 1. A failed or time-limited agent run also returns a nonzero status.

```sh
node dist/cli.js verify --dir "$repo" --verify-cmd "node --test --test-reporter=tap" --require-tests
```

## How learning works

```mermaid
flowchart LR
  A[Tool failure] --> B[Recovery + dependency fingerprints]
  B --> C{Repeated in verified runs?}
  C -->|Yes| D[Candidate in Markdown]
  D --> E[Review in Studio]
  E --> F[Active rule]
  F --> G{Evidence still matches?}
  G -->|Yes| H[Rank for this request]
  G -->|No| I[Withhold and log why]
  H --> J[Model and tools]
  J --> G
  J --> K[Verification gate]
  K --> L[Review or paired evaluation]
  L --> M{Net harm at least two?}
  M -->|Yes| N[Retire and preserve evidence]
  M -->|No| O[Update ranking weight]
  O --> G
```

1. **Capture.** After a failed tool, the next successful non-read tool becomes a possible recovery. For a supported npm command, Pi-Memo saves fingerprints at that moment. A successful transition alone does not prove causality.
   The failure must occur inside the harness session. An external repro followed
   by an immediate successful edit produces no failure-to-recovery transition;
   run the failing check through the agent before editing when collecting
   learning evidence.
2. **Learn.** In full mode, the CLI’s distiller groups recurring errors from distinct successful, verified episodes. It validates model output with Zod. Supported npm advice needs matching historical evidence from at least two episodes. CLI `distill` now generates drafts in `candidates.md`. Studio approval activates a rule. The low-level distiller retains its direct-write option for legacy experiments.
3. **Recheck.** Before each request, compare the relevant root scripts, nested npm run calls, implicit pre/post hooks and direct Node JavaScript entry files. Using Acorn, Pi-Memo can ignore comment changes that preserve the parsed tree. Missing pytest targets under tests/, test/ and testing/ also block reuse. The session records the decision. Withheld advice stays on disk.
4. **Retrieve and compact.** Include up to three eligible rules per request. File scopes take priority, followed by error keywords and task keywords. Stack alone never activates advice. The compactor trims stale reads and long output at 60% of budget, then can create a structured handoff above 80%. Compaction controls the current conversation. Rules carry reviewed experience into a new one.
5. **Verify.** The default gate checks the configured or detected command’s exit status. A completed run can be unverified. With `--require-tests`, a recognizable passing Node TAP or pytest summary is required. This is a text check on a trusted runner. It cannot establish test quality or detect all misleading output.

See [architecture and module map](docs/ARCHITECTURE.md) and [experiments, limitations and related work](docs/EVALUATION.md).

## Run a real agent

Use a trusted disposable checkout. Local file edits and shell commands have host access. Provider requests may include source, errors and rules. Keep session data and the private Studio URL out of public repositories.

```sh
npm --prefix web run build
repo=/path/to/trusted-copy
node dist/cli.js serve --dir "$repo" --provider ollama --model qwen3.5:9b --auto-distill
```

Open the private loopback URL printed by the CLI. Chat runs a task, Rules shows candidates, source episodes and dependency checks, and Diff shows tracked changes since HEAD including earlier edits. Ctrl+C stops the server. Local model examples require Ollama with the named model installed.

```sh
node dist/cli.js chat --dir "$repo" --provider ollama --model qwen3.5:9b
node dist/cli.js history --dir "$repo"
node dist/cli.js history --dir "$repo" --id SESSION_ID
node dist/cli.js chat --dir "$repo" --provider ollama --model qwen3.5:9b --id SESSION_ID
```

Use the eight-character ID from history. Each follow-up links to its parent. Resuming reconstructs the conversation without rolling files back. Use `/new` to start fresh or `/exit` to stop. Find chats under `.pi-memo/sessions/<timestamp>-<id>.jsonl`, recovery summaries in `.pi-memo/episodes.jsonl`, and reviewed advice in `.pi-memo/rules.md`.

### Scope an approved rule to a directory

Add this line beneath the triggers in the relevant rule in `.pi-memo/rules.md` (Node 22.5+).

```markdown
- **Paths:** src/payments/**, src/refunds/**
```

Use comma-separated repository-relative globs. Only include both directories if the advice applies to both. A successful `read` activates matches for the next request. A new batch of reads replaces the previous paths. A direct `edit` or `write` targeting eligible scoped advice can pause for another model turn to show it first. Shell writes bypass this check. The harness rechecks repository evidence and retirement status on each request. Unscoped rules use keywords. The three-rule limit counts entries, not tokens.


For a Node project with node:test tests, try the fixed check tool.

```sh
node dist/cli.js run --dir "$repo" --mode full --provider ollama --model qwen3.5:9b \
  --checks-only --verify-cmd "node --test --test-reporter=tap" --require-tests \
  --prompt "Fix the failing cart total test without changing tests."
```

`--checks-only` removes the general bash tool. The model can edit files, including code the check executes. This mode is not isolation. Use the default shell in a trusted environment when collecting npm command recoveries. See `node dist/cli.js help` for Docker, provider, turn and budget settings.

## Proven Evidence

Run `npm test` to verify the harness and CLI. See [docs/EVALUATION.md](docs/EVALUATION.md) for the measurement protocol.

### 1. Cross-Session Memory Transfer (Qualifying Public Repo)

On `markedjs/marked` (`nvidia/nemotron-3.5-super-vl-120b-a12b`, `maxTurns=25`, `protectTests=true`), rule `R-01` (*"Run `npm run build:esbuild` before tests to regenerate stale dist ESM build artifacts."*) was distilled from 3 earlier passing commits (`c06a55b`, `98ebb9f`, `78d948c`; 510,223 learning tokens, `minOccurrences: 2`, with `esbuild.config.js` and `build:esbuild` fingerprints) and proactively injected on Turn 1 of held-out commit [`23b1706`](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) (`src/Renderer.ts`):

| Repository | Held-Out Commit | `NoRules` (0 rules) | `WithRules` (`R-01` @ T1) | Turn Δ | Token Δ% | Break-Even |
| --- | --- | --- | --- | ---: | ---: | ---: |
| `markedjs/marked` | [`23b1706`](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) | **PASS** (18 turns, 91,847 tokens) | **PASS** (**13 turns, 50,717 tokens**) | **`-5`** | **`-44.8%`** | **13 tasks** |

Raw artifact: [eval/artifacts/marked-empty-code-block.json](eval/artifacts/marked-empty-code-block.json). All raw runs—including non-qualifying, rate-limited, or withheld repos—are logged honestly in [eval/real-repos/results.md](eval/real-repos/results.md).

### 2. `gh pi-memo` & Claude Code Rule/Instruction Audit

```sh
gh pi-memo --dir . --instructions AGENTS.md --paths --json
```

*(Also available in Claude Code via `.claude-plugin/plugin.json` as `/pi-memo:audit-rules`.)*

| Public Repo | File Audited | Stale Reference Flagged | Suggested Live Path(s) |
| --- | --- | --- | --- |
| [`ZJU-PL/pyflow`](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28) | `AGENTS.md` | `tests/ifds` | `tests/analysis/ifds`, `tests/checker/ifds`, `src/pyflow/analysis/ifds` |
| [`replicate/cog`](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/AGENTS.md#L317) | `AGENTS.md` | `python/cog/base_predictor.py` | `python/cog/predictor.py` |

See [eval/rule-audit/README.md](eval/rule-audit/README.md) and [eval/artifacts/rule-file-audit.json](eval/artifacts/rule-file-audit.json) for full reproduction commands and JSON outputs.
