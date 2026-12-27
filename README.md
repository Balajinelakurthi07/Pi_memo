# Pi-Memo

**Learn from fixes. Catch stale rules.**

A coding agent can waste a session rediscovering how to rebuild a project. It can also waste one following yesterday’s instructions after a directory moves. Pi-Memo handles both problems. You can use the audit tools with your current agent, even if you never run the harness.

### Learn rules from coding sessions

The **coding harness** connects repeated failures to verified recoveries and drafts a rule for review. Once you approve it, Pi-Memo checks the repository before supplying that rule on a different task.

In Marked, the agent learned to run `npm run build:esbuild` before testing. On a later bug, the script still matched and the agent received the reminder on turn one.

[Run the harness](#run-the-memory-harness) · [Compare both Marked runs](#memory-transfer-on-marked)

### Audit instructions you already have

The **GitHub CLI extension and Claude Code plugin** flag missing paths in `AGENTS.md` and `CLAUDE.md`. For existing Pi-Memo rules, they can also check required paths and recorded file or npm script fingerprints. You review the findings. Auditing a document leaves it unchanged and does not add it to agent memory.

In Pyflow, the audit flagged `tests/ifds` and suggested `tests/analysis/ifds` as one possible replacement. Try it inside a repository after installing the extension.

```sh
gh pi-memo --dir . --instructions AGENTS.md --paths --json
```

[Install the GitHub CLI extension](#install-the-github-cli-extension) · [Use Claude Code](#use-claude-code) · [Check a local folder in Chrome](#use-chrome) · [Inspect Pyflow and Cog](#static-instruction-audits)

## Verified benchmarks

### Memory transfer on Marked

Marked tests import a compiled bundle. An edit to TypeScript can leave those tests running old code. Three passing training tasks yielded **R-01**, a reminder to run `npm run build:esbuild` before testing. On a separate empty-code-block bug, the recorded script fingerprint matched and the agent received R-01 on turn 1. Both sessions eventually ran the build.

| Held-out fix | NoRules · 0 rules | WithRules · R-01 | Difference |
| --- | --- | --- | --- |
| [Marked 23b1706](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) | PASS · 18 turns · 91,847 tokens | PASS · 13 turns · 50,717 tokens | 5 fewer turns · 41,130 fewer tokens (44.8%) |

**Scope of the result.** One selected pair used the same prompt and NVIDIA Nemotron 3.5 Super VL model on the parent of the linked fix. Both patches passed the regression and hidden checks after rebuilding. The baseline used compaction mode and the assisted session used full mode. Neither compacted. A separate full-mode repeat lacked a passing baseline. This comparison cannot isolate the rule's effect or predict typical savings.

**Learning cost.** The three training runs used 510,223 tokens. Recovering that cost at 41,130 tokens per task would take **13 comparable tasks**. This projection excludes distillation, retries and evaluation overhead. End-to-end savings remain unmeasured.

[Per-turn usage, injections and patches](eval/artifacts/marked-empty-code-block.json) · [Training history](eval/artifacts/marked-transfer.json) · [Separate repeat](eval/artifacts/marked-empty-code-block-repeat.json)

**Precision gating.** Five other studies (ajv-formats, uuid, acorn, yaml and minimatch) recorded zero assisted injections. We assign no savings to those runs. Zero injections cannot tell us whether every relevant rule was found. [Study records and replay instructions](eval/real-repos/results.md)

### Static instruction audits

These findings come from pinned AGENTS.md files. Each GitHub CLI invocation exited 1. Suggested paths exist in the corresponding Git tree and need maintainer review.

| Source | Missing reference | Candidates | CLI output |
| --- | --- | --- | --- |
| [Pyflow · line 28](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28) | `tests/ifds` | `tests/analysis/ifds`, `tests/checker/ifds`, `src/pyflow/analysis/ifds` | [JSON](eval/artifacts/pyflow-paths.json) |
| [Cog · line 317](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/AGENTS.md#L317) | `python/cog/base_predictor.py` | `python/cog/predictor.py` | [JSON](eval/artifacts/cog-paths.json) |

The checker looks for literal paths under known roots in inline or fenced code. Symbols and generated paths can produce false positives. The [separate rule-file audit](eval/artifacts/rule-file-audit.json) used YAML derived from these references. [Reproduce both audits](eval/rule-audit/README.md).

## Architecture

```mermaid
flowchart TD
  Task["Task"] --> H["Pi-Memo harness"]
  H <--> P["Providers · google or openai-compat<br/>RateLimiter when RPM is set · 429 backoff"]
  H --> G["LoopDetector · edit oscillation cap<br/>Block Git when .git is absent<br/>Optional protectTests for edit and write"]
  G --> S["Local or Docker sandbox<br/>bash -o pipefail -c · Docker sh fallback"]
  S --> E["EpisodeRecorder · failures and recoveries"]
  E --> D["PatternDistiller · minOccurrences: 2<br/>Cluster evidence · filter read-only commands and incomplete quotes<br/>Carry AST and script fingerprints"]
  D --> V["Review candidates.md"]
  V --> R["Frozen .pi-memo/rules.md"]
  R --> C{"File and package.json fingerprints still valid?"}
  C -->|Yes| T["RuleRetriever · turn 1 scriptSnapshot match<br/>or reactive error match"]
  C -->|No| W["Withhold for review"]
  T --> H
  H --> F["Session evidence and feedback"]
  F --> V
  subgraph Audit["Static audit"]
    CC["Claude Code · .claude-plugin/plugin.json<br/>commands/audit-rules.md"] --> CLI["gh pi-memo or pi-memo audit"]
    CLI --> A["Git tree path check"]
    CLI --> B["Tracked script · sh -n syntax check"]
    Chrome["Chrome · selected folder"] --> M["Shared literal path matcher"]
    A --> M
  end
  CLI --> C
```

[Harness](src/core/harness.ts) · [Episodes](src/memory/episode-store.ts) · [Distillation](src/memory/pattern-distiller.ts) · [Retrieval](src/memory/retriever.ts) · [Path matcher](src/memory/path-check.ts)

## Walkthrough

### Inspect the evidence offline

From the project root with Node.js 22.18+ and npm, run the following. The verifier sums per-turn usage and checks the recorded turn-1 injection. No API key is needed.

```sh
npm install && npm run build
node eval/marked/verify-release.mjs
npm link
```

For a full patch rebuild, follow the [Marked replay](eval/real-repos/results.md#marked). To preview the website, run `npm --prefix web ci && npm --prefix web run dev`.

### Run the memory harness

Set `OPENAI_API_KEY` in your shell for the provider you use. The example uses NVIDIA NIM. Run only in an isolated, trusted checkout. Local commands execute on your machine and tool guards do not isolate shell writes.

```sh
REPO=/absolute/path/to/checkout
export OPENAI_COMPAT_BASE_URL=https://integrate.api.nvidia.com/v1
export PI_MEMO_RPM=20
MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
pi-memo run --dir "$REPO" --mode full --provider openai-compat --model "$MODEL" \
  --sandbox local --prompt "Diagnose the failing test, fix the source and verify the change."
pi-memo history --dir "$REPO"
cat "$REPO/.pi-memo/episodes.jsonl"
```

Session traces live in `.pi-memo/sessions/`. Episode files appear when evidence is recorded. After related failures and recoveries across at least two episodes, draft a rule and review it in the local Studio.

```sh
npm --prefix web ci && npm --prefix web run build
pi-memo distill --dir "$REPO" --provider openai-compat --model "$MODEL"
pi-memo serve --dir "$REPO" --provider openai-compat --model "$MODEL"
```

Open the private URL printed by Studio. Check the evidence and scope before approving a draft from `.pi-memo/candidates.md`. Inspect the approved rule with `cat "$REPO/.pi-memo/rules.md"`. Run a different task in full mode and look for `rule_check` and `rule_injection` events in the new session. Keep local traces private.

### Install the GitHub CLI extension

With GitHub CLI installed and authenticated, run from the project root after `npm link`. The extension directory name matters.

```sh
(cd adapters/gh-pi-memo && gh extension install .)
gh pi-memo --dir "$REPO" --instructions AGENTS.md --paths --json
```

Inside a checkout, use `gh pi-memo --dir . --instructions AGENTS.md --paths --json`. The default tree is HEAD. Pass `--base <commit>` to pin a revision. In CI, exit 1 with a findings report flags missing paths. Check stderr separately for tool failures. No model is called.

- `gh pi-memo --dir . --rules rules.yaml --json` checks a Pi-Memo rule file.
- `gh pi-memo --dir . --shell-file agent.sh --json` parses a tracked script using host `/bin/sh -n`. It never executes the script. Bash or BusyBox syntax may differ.
- Without GitHub CLI, replace `gh pi-memo` with `pi-memo audit`.

### Use Claude Code

From the target repository, launch `claude --plugin-dir /absolute/path/to/Pi_memo`, then enter the following slash command.

```text
/pi-memo:audit-rules AGENTS.md
```

The [command](commands/audit-rules.md) asks Claude to invoke the installed CLI and summarize findings. The path check itself is deterministic. Claude usage may incur model costs.

### Use Chrome

Run `npm run build:chrome`. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/chrome`. Click Pi-Memo and choose a checkout and Markdown file. The [extension](adapters/chrome) reads file names and the chosen document locally. It has no network access or write action. It includes untracked files and skips .git and node_modules, so use the CLI for a reproducible commit audit.

### Verify the release

```sh
npm run build && npm test
npm --prefix web ci && npm --prefix web run build
npm run build:chrome
```
