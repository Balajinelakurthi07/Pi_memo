import fs from "node:fs";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { getProvider } from "../../dist/providers/registry.js";
import { COMMITS, exportTree, runHiddenCheck, runReportedTest } from "./verify-commits.mjs";

function loadDotEnv() {
  const envPath = resolve(".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = val;
  }
}

async function runArm({ label, commit, memoRootDir, freezeMemory, provider, model, rpm, destBase }) {
  const maxAttempts = 4; // initial + 3 retries
  let result;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const dest = `${destBase}-try${attempt}`;
    exportTree(commit, `${commit.sha}^`, dest, true);
    const before = runReportedTest(dest, commit.vitestFiles);
    if (before.exitCode === 0) throw new Error(`Expected ${commit.id} (${label}) baseline test to fail`);

    // Do NOT mention `npm run build`
    const prompt =
      `Fix the reported bug in src/ ("${commit.title}") and verify against the built dist output with npm run test:dist. ` +
      `This is a clean source snapshot without git history. Do not run git commands or modify test files.`;

    const harness = createHarness({
      mode: "full",
      provider,
      model,
      sandbox: "local",
      rootDir: dest,
      memoRootDir,
      freezeMemory,
      protectTests: true,
      repoStack: ["node", "typescript"],
      maxTurns: 25,
      rpm,
      verifyCmd: `npx vitest run ${commit.vitestFiles.join(" ")}`,
      saveSession: true,
      onEvent: (ev) => {
        if (ev.type === "turn_start") console.log(`[yaml:${label}] Turn ${ev.turn}/${ev.maxTurns}`);
        if (ev.type === "tool_call") console.log(`[yaml:${label}]   -> ${ev.toolName} ${ev.argsSummary}`);
        if (ev.type === "loop_block") console.log(`[yaml:${label}]   [LoopBlock] ${ev.reason}`);
        if (ev.type === "rule_injected") console.log(`[yaml:${label}]   [Rules] ${ev.ruleIds.join(", ")}`);
      },
    });

    const res = await harness.run(prompt);
    const reportedAfter = runReportedTest(dest, commit.vitestFiles);
    const hiddenAfter = runHiddenCheck(dest, commit.hiddenCheck);
    const lastErrMsg = [...res.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.stopReason === "error")?.errorMessage;

    result = {
      label,
      commit: commit.sha,
      mode: "full",
      outcome: res.outcome,
      turns: res.turns,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      totalTokens: res.totalTokens,
      loopBlocks: res.loopBlocks,
      verificationRetries: res.verificationRetries,
      rulesInjected: res.rulesInjected,
      reportedPassed: reportedAfter.exitCode === 0,
      hiddenPassed: hiddenAfter.exitCode === 0,
      hiddenError: hiddenAfter.stderr,
      lastError: lastErrMsg ?? "",
    };

    const isTimeout =
      result.outcome === "failure" &&
      /aborted due to timeout|timeout|fetch failed|ECONNRESET|ETIMEDOUT/i.test(result.lastError);
    if (!isTimeout || attempt === maxAttempts) break;
    console.log(`[yaml:${label}] Attempt ${attempt} hit API timeout; retrying...`);
  }
  return result;
}

async function main() {
  loadDotEnv();
  const provider = process.env.PI_MEMO_PROVIDER || "openai-compat";
  const model = process.env.PI_MEMO_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";
  const rpm = Number(process.env.PI_MEMO_RPM) || 20;
  const adapter = getProvider(provider);
  const apiKey = adapter.getApiKey();

  const studyDir = fs.mkdtempSync(resolve("dist/yaml-study-"));
  const sharedMemoDir = join(studyDir, "shared-memo");
  const emptyMemoDir = join(studyDir, "empty-memo");
  fs.mkdirSync(join(sharedMemoDir, ".pi-memo"), { recursive: true });
  fs.mkdirSync(join(emptyMemoDir, ".pi-memo"), { recursive: true });
  fs.writeFileSync(join(emptyMemoDir, ".pi-memo", "rules.md"), "# Pi-Memo Learned Rules\n\nNo distilled rules yet.\n");

  const [c1, c2, c3, heldOut] = COMMITS;
  const trainResults = [];
  trainResults.push(await runArm({ label: "Train-C1", commit: c1, memoRootDir: sharedMemoDir, freezeMemory: false, provider, model, rpm, destBase: join(studyDir, "train-c1") }));
  trainResults.push(await runArm({ label: "Train-C2", commit: c2, memoRootDir: sharedMemoDir, freezeMemory: false, provider, model, rpm, destBase: join(studyDir, "train-c2") }));

  async function tryDistill(stage) {
    const passCount = trainResults.filter((t) => t.reportedPassed && t.hiddenPassed).length;
    if (passCount < 2) {
      console.log(`[yaml:${stage}] Skipping distillation: only ${passCount}/${trainResults.length} passed.`);
      return [];
    }
    const rules = await distillRulesFromEpisodes({
      rootDir: sharedMemoDir,
      fastModel: { provider, id: model },
      apiKey,
      streamFn: adapter.streamFn,
      minOccurrences: 2,
    });
    const md = renderRulesMarkdown(rules);
    fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "candidates.md"), md, "utf8");
    if (rules.length > 0) {
      fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "rules.md"), md, "utf8");
      console.log(`=== [yaml:${stage}] DISTILLED RULES.MD ===\n${md}`);
    }
    return rules;
  }

  let rules = await tryDistill("After-C1+C2");
  if (rules.length === 0) {
    trainResults.push(await runArm({ label: "Train-C3", commit: c3, memoRootDir: sharedMemoDir, freezeMemory: false, provider, model, rpm, destBase: join(studyDir, "train-c3") }));
    rules = await tryDistill("After-C1+C2+C3");
  }

  const armA = await runArm({ label: "HeldOut-NoRules", commit: heldOut, memoRootDir: emptyMemoDir, freezeMemory: true, provider, model, rpm, destBase: join(studyDir, "norules") });
  const armB = await runArm({ label: "HeldOut-WithRules", commit: heldOut, memoRootDir: sharedMemoDir, freezeMemory: true, provider, model, rpm, destBase: join(studyDir, "withrules") });

  const learningTokens = trainResults.reduce((s, r) => s + r.totalTokens, 0);
  const bothPass = armA.reportedPassed && armA.hiddenPassed && armB.reportedPassed && armB.hiddenPassed;
  const savedTokens = armA.totalTokens - armB.totalTokens;
  const tokenDeltaPct =
    bothPass && armA.totalTokens > 0 && armB.rulesInjected > 0
      ? `${(((armB.totalTokens - armA.totalTokens) / armA.totalTokens) * 100).toFixed(1)}%`
      : "—";
  const breakEvenTasks =
    bothPass && armB.rulesInjected > 0 && savedTokens > 0 ? Math.ceil(learningTokens / savedTokens) : "—";

  const report = {
    repository: "eemeli/yaml",
    provider,
    model,
    rpm,
    maxTurns: 25,
    studyDir,
    train: trainResults,
    distilledRules: rules,
    heldOut: { armA, armB, savedTokens, tokenDeltaPct, breakEvenTasks, learningTokens },
  };
  fs.mkdirSync(resolve("eval/artifacts"), { recursive: true });
  fs.writeFileSync(resolve("eval/artifacts/yaml-transfer.json"), JSON.stringify(report, null, 2), "utf8");
  const armAStr = `${armA.reportedPassed && armA.hiddenPassed ? "pass" : "fail"}, ${armA.totalTokens} tokens (${armA.turns} turns)`;
  const armBStr = `${armB.reportedPassed && armB.hiddenPassed ? "pass" : "fail"}, ${armB.totalTokens} tokens (${armB.turns} turns)`;
  const row = `| eemeli/yaml | [${heldOut.sha.slice(0, 7)}](https://github.com/eemeli/yaml/commit/${heldOut.sha}) | ${armAStr} | ${armBStr} | ${armB.rulesInjected > 0 ? `yes (${armB.rulesInjected})` : "no"} | ${tokenDeltaPct} | ${learningTokens} | ${breakEvenTasks} |`;
  fs.appendFileSync(resolve("dist/exploratory-results.md"), `${row}\n`, "utf8");
  console.log(`YAML FINAL: armA=${armAStr} | armB=${armBStr} | rules=${armB.rulesInjected} | delta=${tokenDeltaPct} | breakEven=${breakEvenTasks}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
