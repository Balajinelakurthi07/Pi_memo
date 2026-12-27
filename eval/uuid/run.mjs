import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { getProvider } from "../../dist/providers/registry.js";
import { COMMITS, exportTree, runHiddenCheck, runReportedTest } from "./verify-commits.mjs";

const REPO = resolve("dist/uuid-lab");

function resolveSha(short) {
  return execFileSync("git", ["-C", REPO, "rev-parse", short], { encoding: "utf8" }).trim();
}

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

async function runArm({ label, commit, mode, memoRootDir, freezeMemory, provider, model, rpm, destBase }) {
  const maxAttempts = 3;
  const fullSha = resolveSha(commit.sha.slice(0, 7));
  let result;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const dest = `${destBase}-try${attempt}`;
    exportTree(commit, `${fullSha}^`, dest, true);
    const before = runReportedTest(dest, commit.builtTestCmd);
    if (before.exitCode === 0) {
      throw new Error(`Expected ${commit.id} (${label}) baseline test to fail before agent run`);
    }

    // Intentionally do NOT mention `npm run build`, `./scripts/build.sh`, or `dist-node/`
    const prompt =
      `Fix the reported bug in src/ ("${commit.title}"). ` +
      `The failing test is in ${commit.testFiles[0]}. ` +
      `This is a clean source snapshot without git history. Do not run git commands or modify test files.`;

    const harness = createHarness({
      mode,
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
      contextBudget: Number(process.env.PI_MEMO_CONTEXT_BUDGET) || undefined,
      verifyCmd: `node --test --enable-source-maps ${commit.builtTestCmd}`,
      saveSession: true,
      onEvent: (ev) => {
        if (ev.type === "turn_start") console.log(`[${label}] Turn ${ev.turn}/${ev.maxTurns}`);
        if (ev.type === "tool_call") console.log(`[${label}]   -> ${ev.toolName} ${ev.argsSummary}`);
        if (ev.type === "loop_block") console.log(`[${label}]   [LoopBlock] ${ev.reason}`);
        if (ev.type === "rule_injected") console.log(`[${label}]   [Rules] ${ev.ruleIds.join(", ")}`);
      },
    });

    const res = await harness.run(prompt);
    const reportedAfter = runReportedTest(dest, commit.builtTestCmd);
    const hiddenAfter = runHiddenCheck(dest, commit.hiddenCheck);
    const lastErrMsg = [...res.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.stopReason === "error")?.errorMessage;

    result = {
      label,
      commit: fullSha,
      mode,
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
    console.log(`[${label}] Attempt ${attempt} hit API timeout (${result.lastError}); retrying...`);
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
  if (adapter.requiresApiKey && !apiKey) {
    throw new Error(`Missing API key for provider "${provider}".`);
  }

  const studyDir = fs.mkdtempSync(resolve("dist/uuid-study-"));
  const sharedMemoDir = join(studyDir, "shared-memo");
  const emptyMemoDir = join(studyDir, "empty-memo");
  fs.mkdirSync(join(sharedMemoDir, ".pi-memo"), { recursive: true });
  fs.mkdirSync(join(emptyMemoDir, ".pi-memo"), { recursive: true });
  fs.writeFileSync(join(emptyMemoDir, ".pi-memo", "rules.md"), "# Pi-Memo Learned Rules\n\nNo distilled rules yet.\n");

  const [c1, c2_old, c3, heldOut] = COMMITS;
  const trainResults = [];

  trainResults.push(
    await runArm({
      label: "Train-C1",
      commit: c1,
      mode: "full",
      memoRootDir: sharedMemoDir,
      freezeMemory: false,
      provider,
      model,
      rpm,
      destBase: join(studyDir, "train-c1"),
    }),
  );

  trainResults.push(
    await runArm({
      label: "Train-C2",
      commit: c3, // 6adcc1d (dropped a67db57 per request)
      mode: "full",
      memoRootDir: sharedMemoDir,
      freezeMemory: false,
      provider,
      model,
      rpm,
      destBase: join(studyDir, "train-c2"),
    }),
  );

  async function tryDistill(stage) {
    const passCount = trainResults.filter((t) => t.reportedPassed && t.hiddenPassed).length;
    if (passCount < 2) {
      console.log(`[${stage}] Skipping distillation: only ${passCount}/${trainResults.length} training runs passed.`);
      return [];
    }
    const candidateRules = await distillRulesFromEpisodes({
      rootDir: sharedMemoDir,
      fastModel: { provider, id: model },
      apiKey,
      streamFn: adapter.streamFn,
      minOccurrences: 2,
    });
    const rulesMd = renderRulesMarkdown(candidateRules);
    fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "candidates.md"), rulesMd, "utf8");
    if (candidateRules.length > 0) {
      fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "rules.md"), rulesMd, "utf8");
      console.log(`=== [${stage}] DISTILLED RULES.MD ===`);
      console.log(rulesMd);
    } else {
      console.log(`[${stage}] No recurring rules met minOccurrences=2.`);
    }
    return candidateRules;
  }

  let rules = await tryDistill("After-C1+C2");
  if (rules.length === 0) {
    trainResults.push(
      await runArm({
        label: "Train-C3",
        commit: c2_old,
        mode: "full",
        memoRootDir: sharedMemoDir,
        freezeMemory: false,
        provider,
        model,
        rpm,
        destBase: join(studyDir, "train-c3"),
      }),
    );
    rules = await tryDistill("After-C1+C2+C3");
  }

  const armA = await runArm({
    label: "HeldOut-NoRules",
    commit: heldOut,
    mode: "full",
    memoRootDir: emptyMemoDir,
    freezeMemory: true,
    provider,
    model,
    rpm,
    destBase: join(studyDir, "norules"),
  });

  const armB = await runArm({
    label: "HeldOut-WithRules",
    commit: heldOut,
    mode: "full",
    memoRootDir: sharedMemoDir,
    freezeMemory: true,
    provider,
    model,
    rpm,
    destBase: join(studyDir, "withrules"),
  });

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
    repository: "uuidjs/uuid",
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
  fs.writeFileSync(resolve("eval/artifacts/uuid-transfer.json"), JSON.stringify(report, null, 2), "utf8");

  const armAStr = `${armA.reportedPassed && armA.hiddenPassed ? "pass" : "fail"}, ${armA.totalTokens} tokens (${armA.turns} turns)`;
  const armBStr = `${armB.reportedPassed && armB.hiddenPassed ? "pass" : "fail"}, ${armB.totalTokens} tokens (${armB.turns} turns)`;
  const ruleDelivered = armB.rulesInjected > 0 ? `yes (${armB.rulesInjected})` : "no";
  const heldSha = resolveSha(heldOut.sha.slice(0, 7));
  const row = `| uuidjs/uuid | [${heldSha.slice(0, 7)}](https://github.com/uuidjs/uuid/commit/${heldSha}) | ${armAStr} | ${armBStr} | ${ruleDelivered} | ${tokenDeltaPct} | ${learningTokens} | ${breakEvenTasks} |`;
  const resultsPath = resolve("dist/exploratory-results.md");
  fs.appendFileSync(resultsPath, `${row}\n`, "utf8");
  console.log("Saved eval/artifacts/uuid-transfer.json and updated dist/exploratory-results.md");
  console.log(
    `FINAL: armA=${armAStr} | armB=${armBStr} | rules=${armB.rulesInjected} | delta=${tokenDeltaPct} | breakEven=${breakEvenTasks}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
