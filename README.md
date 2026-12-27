# Pi-Memo

**Learn from fixes. Catch stale rules.**

[Interactive walkthrough](https://pi-memo-web.onrender.com/) · [Choose your agent](https://pi-memo-web.onrender.com/#install) · [Passing public audits](https://github.com/Balajinelakurthi07/Pi_memo/actions/runs/52129819216)

A coding agent can waste a session rediscovering how to rebuild a project. It can also waste one following instructions for a directory that moved. Pi-Memo helps with both.

- **Learn a rule.** The [coding harness](#run-the-memory-harness) drafts advice from repeated recoveries. You approve it. On later tasks the agent checks whether the rule still fits the checkout before using it.
- **Audit existing instructions.** Keep your agent. Check paths in AGENTS.md or CLAUDE.md and dependencies of Pi-Memo rules. Review candidates before editing anything.

## Try it in one command

From the root of a Git repository with a committed AGENTS.md or CLAUDE.md, run this with Node.js 22.18+ and npm.

```sh
npx -y https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0 audit
```

The [versioned package](https://github.com/Balajinelakurthi07/Pi_memo/tree/agent-v1.0.0) downloads from GitHub. It bundles the CLI and MCP server with no additional runtime installs. The check runs locally without a model key. It looks for AGENTS.md first, then CLAUDE.md, then local Pi-Memo rules. Use `--instructions CLAUDE.md --paths` to choose explicitly. Exit 1 flags findings, exit 2 indicates a tool error.

[Integrations](#integrations) · [Public repository evidence](#verified-benchmarks) · [Architecture](#architecture) · [Full harness](#walkthrough)

## Integrations

Choose **one** entry point. The audit tools work independently of the full harness. Commands using `"$PWD"` assume a POSIX shell opened in the target repository.

### Install the GitHub CLI extension

```sh
npx -y https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0 install-gh
```

On macOS and Linux this writes a standalone executable to the GitHub CLI extension directory. It refuses to overwrite an existing installation. Use `gh extension remove pi-memo` to uninstall it.

```sh
gh pi-memo --instructions AGENTS.md --paths --json
gh pi-memo --rules rules.yaml --json
gh pi-memo --shell-file agent.sh --json
```

Paths are checked against HEAD unless you pass `--base <commit>`. Pi-Memo YAML and rules.md audits check local dependencies and fingerprints. Shell mode parses a tracked script with host `/bin/sh -n` without executing it. Bash and BusyBox syntax may differ.

### Use Claude Code

```sh
claude plugin install pi-memo --marketplace Balajinelakurthi07/Pi_memo
```

Restart Claude Code and run `/pi-memo:audit-rules AGENTS.md`. The [plugin](commands/audit-rules.md) asks Claude to run the CLI and summarize findings. This is our [GitHub-hosted marketplace](.claude-plugin/marketplace.json). Claude usage may incur model costs. If your version lacks `--marketplace`, add the source with `claude plugin marketplace add Balajinelakurthi07/Pi_memo` then run `claude plugin install pi-memo@pi-memo-tools`.

### Connect Codex or another MCP client

```sh
codex mcp add pi-memo -- npx -y https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0 mcp --dir "$PWD"
```

Codex registers this server globally with a **fixed checkout**. Use a distinct server name for each project or remove it with `codex mcp remove pi-memo`. Restart the client and ask it to call `audit_instructions` for AGENTS.md and show the candidate paths.

For Claude Code MCP, replace `codex mcp add` with `claude mcp add`. Other stdio clients can use this configuration, replacing the absolute path.

```json
{
  "mcpServers": {
    "pi-memo": {
      "command": "npx",
      "args": ["-y", "https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0", "mcp", "--dir", "/absolute/path/to/checkout"]
    }
  }
}
```

The [read-only server](adapters/agent/server.mjs) exposes three tools.

- `audit_instructions` checks the committed AGENTS.md or CLAUDE.md and returns missing paths and suggestions.
- `validate_rules` checks .pi-memo/rules.md, rules.md, rules.yaml or rules.yml in the working tree.
- `retrieve_rules` accepts a task and optional relative paths. It returns up to three approved rules from .pi-memo/rules.md after evidence and retirement checks.

The client decides when to call tools. MCP does not record conversations, approve drafts or guarantee injection. Review repository advice before executing it. Tool results become visible to the client and potentially its model.

### Check pull requests with GitHub Actions

Save as `.github/workflows/instructions.yml`. The [composite action](action.yml) reads the checked-out commit and annotates missing references. It does not install or run the target repository's code.

```yaml
name: Check agent instructions
on: pull_request
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - uses: Balajinelakurthi07/Pi_memo@v1
        with:
          instructions: AGENTS.md
          fail-on-missing: 'false'
```

Start in warning mode. Set `fail-on-missing` to `'true'` (default) to fail the step. The outputs are `checked` and `missing`. An absent instruction file is an error in either mode.

### Standalone npm installation

```sh
npm install -g https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0
```

Then use `pi-memo-agent audit` or `pi-memo-agent mcp`. This distribution is separate from the full `pi-memo` harness. [Package source](adapters/agent) · [Reproduce the public checks](eval/rule-audit/README.md#agent-integrations)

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

### Integration checks

The standalone CLI, GitHub CLI extension, MCP client and [hosted GitHub Action](https://github.com/Balajinelakurthi07/Pi_memo/actions/runs/52129819216) agreed on **11 references with 1 missing** in Pyflow and **37 references with 4 missing** in Cog. The MCP client also retrieved R-01 from the Marked parent with the recorded rule restored. Claude Code installed the plugin from this repository and connected to the MCP server. Codex registration was tested separately. These checks did not use a paid agent session. [Integration test](adapters/agent/test-public.mjs) · [CI workflow](.github/workflows/public-audits.yml)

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
  Host["Codex or other MCP client"] --> MCP["Read-only stdio tools"]
  MCP --> A
  MCP --> C
  MCP --> T
  PR["GitHub Action"] --> M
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

### Use Chrome

Run `npm run build:chrome`. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/chrome`. Click Pi-Memo and choose a checkout and Markdown file. The [extension](adapters/chrome) reads file names and the chosen document locally. It has no network access or write action. It includes untracked files and skips .git and node_modules, so use the CLI for a reproducible commit audit.

### Verify the release

```sh
npm run build && npm test
npm --prefix web ci && npm --prefix web run build
npm run build:chrome
```
