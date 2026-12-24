# When is a remembered command still useful?

Pi-Memo evaluation notes · 22 December 2026

The most defensible claim is about **when an agent uses evidence**. A rule tied to a successful recovery can become ineligible before the next prompt, even when the command name still exists. This project demonstrates that behavior, measures some benefits on synthetic command choices, and exposes a case where the guard withheld useful information. There is no demonstrated improvement in general bug fixing.

## What was tested

| Study | Unit | What it establishes |
| --- | --- | --- |
| Historical instructions | 3 published examples in pinned Git trees | The referenced path was absent in each snapshot |
| False pass | Temporary pytest and Node projects | A zero exit can conceal an empty test run |
| Public npm guidance | 25 references in 2 repositories | Rechecking dependencies can surface changes behind real instructions |
| Release comparisons | 148 manifest pairs and a separate 57 script pairs with readable source | Same-name changes exist, sometimes outside the manifest |
| Paired command selection | 30 constructed tasks × 2 prompt conditions × 2 model sizes | Selection accuracy, help, harm and input cost |
| Pipeline editing | 16 tasks × 3 memory policies × 2 tool setups | First edit, final state and successful verification can differ |
| Working context | 3 synthetic logs × 4 conditions | What elision can remove and a rule can restore |

The two model sizes share a family. Repeated variants share fixtures. Results are descriptive. Neither 120 sampled answers nor 96 agent runs represent that many independent software problems.

## A real failure pattern

[When Instruction Files Go Stale](https://arxiv.org/abs/2611.09802) describes three kinds of stale guidance and shows how the cost can disappear in a final pass rate. I checked the original trees and built a separate local reproduction of the shell behavior.

| Historical source | Absent path | Candidate to inspect |
| --- | --- | --- |
| [Pyflow AGENTS.md L28](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28) | `tests/ifds` | [tests/analysis/ifds](https://github.com/ZJU-PL/pyflow/tree/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/tests/analysis/ifds) |
| [Cog AGENTS.md L317](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/AGENTS.md#L317) | `python/cog/base_predictor.py` | [python/cog/predictor.py](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/python/cog/predictor.py) |
| [aghub CLAUDE.md L97](https://github.com/AkaraChen/aghub/blob/2a846f29fb144c9e738f1c79a4a9f17c2f5d0c19/CLAUDE.md#L97) | `crates/core/src/agents` | [crates/agents/src/agents](https://github.com/AkaraChen/aghub/tree/2a846f29fb144c9e738f1c79a4a9f17c2f5d0c19/crates/agents/src/agents) |

The path checker inspects literal paths under existing top-level entries in the selected Git tree. It proposed each published replacement first. These examples were known during development, including the dropped filename qualifier in Cog. Eight of 65 references were absent. The remaining five flags have no ground truth. Code spans may name generated or external files. A missing path under a removed top-level directory can be missed. No precision or recall estimate follows. See [all path findings](../eval/artifacts/path-study.json).

A tiny temporary project recreated the Pyflow directory move. Piping pytest through tail returned 0 despite no tests running. Requiring a passing summary rejected it. Pointing to the correct directory ran one passing test. A second fixture checked an empty Node suite, a passing test and a failing test piped through tail. See [captured test output](../eval/artifacts/test-evidence.json). This is a mechanism check. We did not run the paper’s original maintenance tasks or execute the public projects.

The strict check supports a single trusted Node TAP or ordinary pytest summary. Missing, truncated or unusual output may fail closed. A plausible log can still be misleading. Prefer an independently controlled test runner and machine-readable reports in production. A check on an agent-writable project can be changed by the agent.

## Changes behind a stable name

The [instruction audit](../eval/artifacts/instruction-audit.json) compared 9 commands in [ESLint](https://github.com/eslint/eslint/blob/5fb4d4699113c06cd1e8b352afba3c89690fdea2/AGENTS.md) with v10.12.0 and 16 in [Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/153967b395520a79fb9c1839eaa47c0fb73764c0/GEMINI.md#L34) with v0.71.1. All 25 names appeared in the prior documents. Three references led to changed JavaScript files. Six encountered workspace resolution. Two met both conditions, producing seven review items. The three files were scripts/build_sandbox.js, esbuild.config.js and scripts/lint.js. None is proven broken.

The [manifest study](../eval/artifacts/script-history.json) used selected versions of Express, Vite, ESLint, TypeScript and Axios from npm. Prettier yielded no comparable scripts. Of 148 comparisons, 118 were unchanged at this level, four names disappeared, 25 definitions changed and one changed only through nested calls. Compare TypeScript [4.9.5](https://github.com/microsoft/TypeScript/blob/v4.9.5/package.json) and [5.3.3](https://github.com/microsoft/TypeScript/blob/v5.3.3/package.json). The build wrapper survived while its children moved from Gulp to Hereby.

In a separate [entry file study](../eval/artifacts/entrypoint-history.json), 57 comparisons across ESLint, Axios and TypeScript had identifiable JavaScript entry points and stable script definitions in source tags. Thirty-two comparisons flagged parsed changes, representing only **seven distinct file and release transitions**. Shared entry points make these observations highly correlated. One comparison was format-only. The samples are purposive. A high flag count can mean too much review work.

## Paired command selection

Each case asks which opaque command prepares a fixture. Five project names cross six conditions. The eligible cases are unchanged code, a comment edit and an unrelated change. The other cases remove the script, change a child script or retire its entry file. A release note explicitly names the new alias after a move. Stable cases supply no such hint, giving memory a built-in advantage.

We sampled a prompt without advice and the same prompt with advice in alternating order. Local Ollama used Qwen3.5 9B and 4B, temperature zero, seed 17, thinking disabled, one sample per arm. Each policy selects one of the two recorded answers. It does not generate a third answer. The scorer accepts a literal allow-listed npm command, runs the fixed script in a temporary fixture, and checks its output against the task. Model text is never evaluated as shell code.

| Policy | 9B correct | Help / harm | 4B correct | Help / harm | Input tokens per model |
| --- | ---: | ---: | ---: | ---: | ---: |
| No rule | 23 | 0 / 0 | 24 | 0 / 0 | 2,034 |
| Always inject | 27 | 7 / 3 | 26 | 5 / 3 | 3,180 |
| Check script name | 28 | 7 / 2 | 27 | 5 / 2 | 2,989 |
| Check script graph | 29 | 7 / 1 | 27 | 5 / 2 | 2,798 |
| Require matching bytes | 27 | 4 / 0 | 28 | 4 / 0 | 2,416 |
| Check parsed entry code | 30 | 7 / 0 | 29 | 5 / 0 | 2,607 |

Denominator 30 per column. Help means a failure without memory became a pass. Harm is the reverse. Input counts total the selected arms over 30 tasks. The 9B cases informed design, and 4B repeats the same fixtures. Zero observed harms does not guarantee future safety. Inspect [9B](../eval/artifacts/paired-qwen3.5-9b.json) or [4B](../eval/artifacts/paired-qwen3.5-4b.json). In file-invoice, 9B selected amber without advice and delta with the outdated rule. Only amber prepared the correct data.

## The harder file-editing test

Qwen3.5 9B edited a real temporary pipeline.json using the harness. Two projects crossed eight change patterns including an equivalent refactor and an external change invisible to the script graph. Each run had seven turns, at most one verification retry and frozen memory. Policy order rotated. We ran the original tool setup first, investigated a failure, then reran with the updated tool and prompt. There was one sample per cell.

The restricted executor allowed reads of two files and writes to the pipeline. Its test compared parsed JSON to the expected object. It never passed generated commands to a shell. The outside scorer separately compared the final file with the same specification. The fixed tool experiment changed the model’s tool descriptions and system prompt together. Order and generation variability are additional confounders.

| Tool | Memory | First correct | Final correct | Gate verified | Total model tokens |
| --- | --- | ---: | ---: | ---: | ---: |
| Restricted bash | Off | 12 | 15 | 12 | 77,885 |
| Restricted bash | Unpinned | 15 | 15 | 13 | 77,357 |
| Restricted bash | Checked | 13 | 15 | 12 | 80,370 |
| Fixed check | Off | 13 | 16 | 13 | 79,353 |
| Fixed check | Unpinned | 16 | 16 | 16 | 73,210 |
| Fixed check | Checked | 15 | 16 | 15 | 74,477 |

Every row contains 16 runs. Unpinned rules still undergo basic availability checks. In each tool setup, unpinned advice reached 12 cases and checked advice reached eight. Memory did not improve final correctness. Unpinned advice did best on first edits. On inventory-equivalent, unchanged behavior had different syntax, so withholding the rule lost a useful clue. On config-only, dependencies looked unchanged despite a changed task requirement. Neither issue is solved by parsed matching.

In inventory-renamed all three original policies missed the deadline. A [diagnostic run](../eval/artifacts/diagnostic-qwen3.5-9b.json) showed attempts to use unsupported shell commands. The fixed check setup recovered the case across all policies. This observation motivates an explicit tool contract. It does not isolate a causal effect. See the [original](../eval/artifacts/workflows-qwen3.5-9b.json) and [fixed tool](../eval/artifacts/limited-workflows-qwen3.5-9b.json) runs.

## Working context and fresh sessions

The [recall probe](../eval/artifacts/retention.json) deliberately put the one useful command on a line removed during first-stage elision. Qwen 9B recovered 3/3 commands from full logs, 0/3 from elided logs, 3/3 when given correct rules and 0/3 when given obsolete rules. The stale arm bypassed the checker intentionally. The direct probe does not run the complete two-stage compactor.

A separate [fresh-session experiment](../eval/fresh-session.mjs) used two scripted recoveries with real commands and checks. Qwen drafted advice, a temporary fixture simulated approval, then a fresh prompt retrieved it. Removing the script blocked injection. The model could still guess a nonexistent command. A deterministic [regression test](../eval/evidence.mjs) inspects both system prompts around a real mid-session file change.

## Reproduce

Run in a clean checkout with Node 22.13+ and npm. The first three commands after installation are offline.

```sh
npm ci
npm test
npm run replay
npm run demo
```

Replay verifies the saved prompt hashes, reruns allow-listed scripts, re-scores each recorded workflow edit and checks the site mirrors the data. It does not repeat inference. To exercise the pytest case, use a Python environment with pytest installed and run `node eval/empty-test.mjs --pytest`.

For live inference install both named models in local Ollama. New paired and workflow results go to dist/runs. Pass `--record` only when intentionally replacing the archived data. When updating published results, run `node eval/report.mjs --sync`, review the scores and revise the written analysis. Retention and public history scripts regenerate their own artifacts.

```sh
npm run build
node eval/paired.mjs
node eval/paired.mjs --small
node eval/workflows.mjs
node eval/workflows.mjs --checks-only
node eval/fresh-session.mjs
node eval/retention.mjs
```

The optional OpenAI path sends only synthetic paired prompts via the Responses API. Supply OPENAI_API_KEY in the environment and use a model available to your account. Each run makes 60 requests and may incur costs. This adapter has not been run against a live OpenAI account. ChatGPT and API billing are separate. [OpenAI billing guidance](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)

```sh
PI_BENCH_PROVIDER=openai PI_BENCH_MODEL=YOUR_MODEL_ID node eval/paired.mjs
```

To repeat the public studies, run `node eval/script-history.mjs` and `node eval/entrypoint-history.mjs` with network access. For path and instruction checks, prepare the following five exact public trees without running install scripts.

```sh
samples=$(mktemp -d)
node --input-type=module - "$samples" <<'JS'
import {readFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {join} from "node:path"
for (const name of ["path-study","instruction-audit"]) {
  for (const {repo,head,base} of JSON.parse(readFileSync("eval/artifacts/"+name+".json"))) {
    const cwd=join(process.argv[2],repo.split("/")[1])
    execFileSync("git",["init","-q",cwd])
    for (const sha of [base,head].filter(Boolean))
      execFileSync("git",["fetch","-q","--depth=1","https://github.com/"+repo+".git",sha],{cwd})
    execFileSync("git",["checkout","-q","--detach",head??base],{cwd})
  }
}
JS
node eval/path-study.mjs "$samples"
node eval/public-audit.mjs "$samples"
```

## Research and competitive position

| Reference | Implication for this project |
| --- | --- |
| [MemoHarness](https://arxiv.org/abs/2607.14159) | Learn reusable guidance from previous trajectories. Pi-Memo uses a narrower verified recovery mechanism. |
| [CompAct-Bench](https://arxiv.org/abs/2611.25673) | Evaluate retained information, not just shorter prompts. The small probe here is independent of its benchmark results. |
| [MemTrace](https://arxiv.org/abs/2610.04838) | Closest research overlap. It checks stored evidence against repository state. Pi-Memo records command dependencies when a recovery occurs and rechecks them before later use. |
| [MemDev-Bench](https://arxiv.org/abs/2610.27524) | Evaluate history across evolving repositories. Public snapshots are a starting point, not a reproduction of this suite. |
| [Task-conditioned memory utility](https://arxiv.org/abs/2611.03930) | Score downstream outcomes with and without the same memory. Report regressions separately. |
| [STALE](https://arxiv.org/abs/2605.06527) | Detecting obsolescence and taking the right next action are separate capabilities. |
| [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988) | Extra guidance can carry a cost. Measure prompt tokens and task outcomes together. |
| [When Instruction Files Go Stale](https://arxiv.org/abs/2611.09802) | Recreate a hidden failure on a small local project. Check historical paths and require evidence of test execution. |

[GitHub Copilot Memory](https://docs.github.com/en/copilot/concepts/prompting-and-context/copilot-memory) already checks supporting citations. [Claude Code](https://code.claude.com/docs/en/memory) and [Cursor rules](https://cursor.com/docs/context/rules) provide persistent project guidance. [agents-lint](https://github.com/giacomo/agents-lint) and [agentslint](https://github.com/jyablonski/agentslint) already check missing paths and command targets. Pi-Memo’s portfolio contribution is a small inspectable implementation tying together evidence at recovery, dependency checks before reuse, validation of the final test signal and paired outcome measurement. No first-in-market claim is warranted.

## What would disprove the value?

Freeze the checker before selecting a new set of chronological repository tasks. Use only evidence available before each change. Have a maintainer classify rule validity without seeing policy decisions. Compare no rule, unpinned, checked and manually corrected advice using identical tools and randomized order over multiple runs. Measure final correctness with external tests, repeated mistakes, false withholds, review minutes, model tokens and wasted actions. If checking reduces useful recall without lowering total rework, narrow the policy to advisory warnings. Keep multi-agent coordination outside this experiment.
