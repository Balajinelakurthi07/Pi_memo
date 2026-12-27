import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { getProvider } from "../../dist/providers/registry.js";
import { COMMITS } from "./verify-commits.mjs";

const REPO = resolve("dist/marked-lab");
const DEPS = resolve("dist/marked-lab/node_modules");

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

function prepareWorkspace(commit, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", `${commit.sha}^`], {
    maxBuffer: 50 * 1024 * 1024,
  });
  execFileSync("tar", ["-xf", "-", "-C", dest], {
    input: archive,
    maxBuffer: 50 * 1024 * 1024,
  });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");

  if (commit.testContent) {
    fs.writeFileSync(join(dest, commit.testFile), commit.testContent, "utf8");
  } else {
    const testPatch = execFileSync("git", ["-C", REPO, "diff", `${commit.sha}^`, commit.sha, "--", commit.testFile], {
      encoding: "utf8",
    });
    execFileSync("patch", ["-p1"], { cwd: dest, input: testPatch });
  }

  // Build baseline lib/ once so unit tests run immediately and fail on the real bug
  const build = spawnSync("npm", ["run", "build:esbuild"], { cwd: dest, encoding: "utf8", timeout: 30_000 });
  if (build.status !== 0) {
    throw new Error(`Initial build:esbuild failed for ${commit.id}: ${build.stderr}`);
  }
}

function runReportedTest(dir, testFile) {
  const r = spawnSync(process.execPath, ["--test", testFile], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-600) };
}

function runHiddenCheck(dir, script) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: dir,
    encoding: "utf8",
    timeout: 15_000,
  });
  return { exitCode: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || "" };
}

async function runArm(opts) {
  const maxAttempts = 2;
  let lastResult;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptDest = attempt === 1 ? opts.dest : `${opts.dest}-retry${attempt}`;
    if (fs.existsSync(attemptDest)) fs.rmSync(attemptDest, { recursive: true, force: true });
    lastResult = await runArmOnce({ ...opts, dest: attemptDest });
    const isTransientFailure =
      lastResult.outcome === "failure" &&
      /timeout|abort|fetch failed|ECONNRESET|ETIMEDOUT/i.test(lastResult.lastError ?? "");
    if (!isTransientFailure || attempt === maxAttempts) {
      return lastResult;
    }
    console.log(`[${opts.label}] Transient API timeout/error (${lastResult.lastError}); retrying once...`);
  }
  return lastResult;
}

async function runArmOnce({ label, commit, mode, memoRootDir, freezeMemory, provider, model, rpm, dest }) {
  prepareWorkspace(commit, dest);
  const before = runReportedTest(dest, commit.testFile);
  if (before.exitCode === 0) {
    throw new Error(`Expected ${commit.id} (${label}) baseline ${commit.testFile} to fail before agent run`);
  }

  // Intentionally do NOT mention `npm run build` — let the agent discover it organically
  const prompt =
    `Fix the reported bug in src/ ("${commit.title}"). ` +
    `The failing test is in ${commit.testFile} (run with \`node --test ${commit.testFile}\`). ` +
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
    maxTurns: 30,
    rpm,
    verifyCmd: `node --test ${commit.testFile}`,
    saveSession: true,
    onEvent: (ev) => {
      if (ev.type === "turn_start") console.log(`[${label}] Turn ${ev.turn}/${ev.maxTurns}`);
      if (ev.type === "tool_call") console.log(`[${label}]   -> ${ev.toolName} ${ev.argsSummary}`);
      if (ev.type === "loop_block") console.log(`[${label}]   [LoopBlock] ${ev.reason}`);
      if (ev.type === "rule_injected") console.log(`[${label}]   [Rules] ${ev.ruleIds.join(", ")}`);
    },
  });

  const res = await harness.run(prompt);
  // Score strictly against the agent's workspace (rebuilding if src changed won't cheat since agent must build)
  const reportedAfter = runReportedTest(dest, commit.testFile);
  const hiddenAfter = runHiddenCheck(dest, commit.hiddenCheck);
  const lastErrMsg = [...res.messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.stopReason === "error")?.errorMessage;

  return {
    label,
    commit: commit.sha,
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
}

async function main() {
  loadDotEnv();
  const provider = process.env.PI_MEMO_PROVIDER || "openai-compat";
  const model = process.env.PI_MEMO_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";
  const rpm = Number(process.env.PI_MEMO_RPM) || 20;
  if (!process.env.OPENAI_BASE_URL && model.startsWith("nvidia/")) {
    process.env.OPENAI_BASE_URL = "https://integrate.api.nvidia.com/v1";
  }

  const adapter = getProvider(provider);
  const apiKey = adapter.getApiKey();
  if (adapter.requiresApiKey && !apiKey) {
    throw new Error(`Missing API key for provider "${provider}".`);
  }

  const studyDir = fs.mkdtempSync(resolve("dist/marked-study-"));
  const sharedMemoDir = join(studyDir, "shared-memo");
  fs.mkdirSync(join(sharedMemoDir, ".pi-memo"), { recursive: true });

  const [c1, c2, c3, heldOut] = COMMITS;

  const trainResults = [];
  const trainC1 = await runArm({
    label: "Train-C1",
    commit: c1,
    mode: "full",
    memoRootDir: sharedMemoDir,
    freezeMemory: false,
    provider,
    model,
    rpm,
    dest: join(studyDir, "train-c1"),
  });
  trainResults.push(trainC1);

  const trainC2 = await runArm({
    label: "Train-C2",
    commit: c2,
    mode: "full",
    memoRootDir: sharedMemoDir,
    freezeMemory: false,
    provider,
    model,
    rpm,
    dest: join(studyDir, "train-c2"),
  });
  trainResults.push(trainC2);

  async function tryDistill(stageLabel) {
    const verifiedPassCount = trainResults.filter((t) => t.reportedPassed && t.hiddenPassed).length;
    if (verifiedPassCount < 2) {
      console.log(
        `[${stageLabel}] Skipping distillation: only ${verifiedPassCount}/${trainResults.length} training runs passed both reported and hidden checks.`,
      );
      return [];
    }
    const candidateRules = await distillRulesFromEpisodes({
      rootDir: sharedMemoDir,
      fastModel: { provider, id: model },
      apiKey,
      streamFn: adapter.streamFn,
      minOccurrences: 2,
    });
    const candidatesMd = renderRulesMarkdown(candidateRules);
    fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "candidates.md"), candidatesMd, "utf8");
    if (candidateRules.length > 0) {
      fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "rules.md"), candidatesMd, "utf8");
      console.log(
        `[${stageLabel}] Distilled ${candidateRules.length} verified rule(s) into ${join(sharedMemoDir, ".pi-memo", "rules.md")}`,
      );
    } else {
      console.log(`[${stageLabel}] No recurring rules met minOccurrences=2 across verified passing episodes.`);
    }
    return candidateRules;
  }

  let rules = await tryDistill("After-C1+C2");
  if (rules.length === 0) {
    const trainC3 = await runArm({
      label: "Train-C3",
      commit: c3,
      mode: "full",
      memoRootDir: sharedMemoDir,
      freezeMemory: false,
      provider,
      model,
      rpm,
      dest: join(studyDir, "train-c3"),
    });
    trainResults.push(trainC3);
    rules = await tryDistill("After-C1+C2+C3");
  }

  const armA = await runArm({
    label: "HeldOut-NoRules",
    commit: heldOut,
    mode: "compaction",
    memoRootDir: join(studyDir, "heldout-norules-memo"),
    freezeMemory: true,
    provider,
    model,
    rpm,
    dest: join(studyDir, "heldout-norules"),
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
    dest: join(studyDir, "heldout-withrules"),
  });

  const learningTokens = trainResults.reduce((sum, r) => sum + r.totalTokens, 0);
  const bothPass =
    armA.reportedPassed && armA.hiddenPassed && armB.reportedPassed && armB.hiddenPassed;
  const tokenDeltaPct =
    bothPass && armA.totalTokens > 0
      ? `${(((armB.totalTokens - armA.totalTokens) / armA.totalTokens) * 100).toFixed(1)}%`
      : "—";

  const report = {
    repository: "markedjs/marked",
    provider,
    model,
    rpm,
    studyDir,
    train: trainResults,
    distilledRules: rules,
    heldOut: { armA, armB, tokenDeltaPct, learningTokens },
  };

  fs.mkdirSync(resolve("eval/artifacts"), { recursive: true });
  fs.writeFileSync(resolve("eval/artifacts/marked-transfer.json"), JSON.stringify(report, null, 2), "utf8");

  const armAStr = `${armA.reportedPassed && armA.hiddenPassed ? "pass" : "fail"}, ${armA.totalTokens} tokens (${armA.turns} turns)`;
  const armBStr = `${armB.reportedPassed && armB.hiddenPassed ? "pass" : "fail"}, ${armB.totalTokens} tokens (${armB.turns} turns)`;
  const ruleDelivered = armB.rulesInjected > 0 ? "yes" : "no";
  const row = `| markedjs/marked | [${heldOut.sha.slice(0, 7)}](https://github.com/markedjs/marked/commit/${heldOut.sha}) | ${armAStr} | ${armBStr} | ${ruleDelivered} | ${tokenDeltaPct} | ${learningTokens} | — |`;

  const resultsPath = resolve("eval/real-repos/results.md");
  const existing = fs.readFileSync(resultsPath, "utf8");
  const updated = existing.replace(/(\| vercel\/ms[^\n]*\n)/, `$1${row}\n`);
  fs.writeFileSync(resultsPath, updated, "utf8");
  console.log("Saved eval/artifacts/marked-transfer.json and updated eval/real-repos/results.md");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
