import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { getProvider } from "../../dist/providers/registry.js";
import { COMMITS } from "./verify-commits.mjs";

const REPO = resolve("dist/qs-lab");
const DEPS = resolve("dist/qs-lab/node_modules");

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
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function prepareWorkspace(commit, dest, applyTestPatch = true) {
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", `${commit.sha}^`], {
    maxBuffer: 50 * 1024 * 1024,
  });
  execFileSync("tar", ["-xf", "-", "-C", dest], {
    input: archive,
    maxBuffer: 50 * 1024 * 1024,
  });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  if (applyTestPatch) {
    const testPatch = execFileSync("git", ["-C", REPO, "diff", `${commit.sha}^`, commit.sha, "--", "test/parse.js"], {
      encoding: "utf8",
    });
    execFileSync("patch", ["-p1"], { cwd: dest, input: testPatch });
  }
}

function runReportedTest(dir) {
  const r = spawnSync("./node_modules/.bin/tape", ["test/parse.js"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-600) };
}

function runHiddenCheck(dir, script) {
  const r = spawnSync(process.execPath, ["-e", script], {
    cwd: dir,
    encoding: "utf8",
    timeout: 10_000,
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
  prepareWorkspace(commit, dest, true);
  const before = runReportedTest(dest);
  if (before.exitCode === 0) {
    throw new Error(`Expected ${commit.id} (${label}) baseline test/parse.js to fail before agent run`);
  }

  const prompt =
    `Fix the bug in lib/parse.js for commit "${commit.title}". ` +
    `This is a clean source snapshot without git history. Do not run git commands and do not modify test/parse.js; read the source and run the test suite directly. ` +
    `First run \`./node_modules/.bin/tape test/parse.js\` to observe the failing assertion, ` +
    `then inspect lib/parse.js, make the minimal fix, and verify \`./node_modules/.bin/tape test/parse.js\` passes.`;

  const harness = createHarness({
    mode,
    provider,
    model,
    sandbox: "local",
    rootDir: dest,
    memoRootDir,
    freezeMemory,
    protectTests: true,
    repoStack: ["node"],
    maxTurns: 25,
    rpm,
    verifyCmd: "./node_modules/.bin/tape test/parse.js",
    saveSession: true,
    onEvent: (ev) => {
      if (ev.type === "turn_start") console.log(`[${label}] Turn ${ev.turn}/${ev.maxTurns}`);
      if (ev.type === "tool_call") console.log(`[${label}]   -> ${ev.toolName} ${ev.argsSummary}`);
      if (ev.type === "loop_block") console.log(`[${label}]   [LoopBlock] ${ev.reason}`);
      if (ev.type === "rule_injected") console.log(`[${label}]   [Rules] ${ev.ruleIds.join(", ")}`);
    },
  });

  const res = await harness.run(prompt);
  const reportedAfter = runReportedTest(dest);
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
  const provider = process.env.PI_MEMO_PROVIDER || "google";
  const model = process.env.PI_MEMO_MODEL || "gemini-3.5-flash-lite";
  const rpm = Number(process.env.PI_MEMO_RPM) || 10;

  const adapter = getProvider(provider);
  const apiKey = adapter.getApiKey();
  if (adapter.requiresApiKey && !apiKey) {
    throw new Error(`Missing API key for provider "${provider}". Export GEMINI_API_KEY (or set it in .env) and re-run.`);
  }

  const studyDir = fs.mkdtempSync(resolve("dist/qs-study-"));
  const sharedMemoDir = join(studyDir, "shared-memo");
  fs.mkdirSync(join(sharedMemoDir, ".pi-memo"), { recursive: true });

  const [c1, c2, c3] = COMMITS;

  // Step 4: Train on C1 and C2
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

  // Step 5: Strictly refuse to distill from failed/unverified training runs (no minOccurrences: 1 fallback)
  const verifiedPassCount = [trainC1, trainC2].filter((t) => t.reportedPassed && t.hiddenPassed).length;
  let rules = [];
  if (verifiedPassCount < 2) {
    console.log(
      `Skipping distillation: only ${verifiedPassCount}/2 training runs passed both reported and hidden checks. No rules will be injected into C3.`,
    );
  } else {
    rules = await distillRulesFromEpisodes({
      rootDir: sharedMemoDir,
      fastModel: { provider, id: model },
      apiKey,
      streamFn: adapter.streamFn,
      minOccurrences: 2,
    });
    const candidatesMd = renderRulesMarkdown(rules);
    fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "candidates.md"), candidatesMd, "utf8");
    if (rules.length > 0) {
      fs.writeFileSync(join(sharedMemoDir, ".pi-memo", "rules.md"), candidatesMd, "utf8");
      console.log(`Distilled ${rules.length} verified rule(s) into ${join(sharedMemoDir, ".pi-memo", "rules.md")}`);
    } else {
      console.log("No recurring rules met minOccurrences=2 across verified passing episodes. No rules will be injected into C3.");
    }
  }

  // Step 6: Held-out C3 (Baseline vs Full)
  const armA = await runArm({
    label: "C3-Baseline",
    commit: c3,
    mode: "baseline",
    memoRootDir: join(studyDir, "c3-baseline-memo"),
    freezeMemory: true,
    provider,
    model,
    rpm,
    dest: join(studyDir, "c3-baseline"),
  });

  const armB = await runArm({
    label: "C3-Full",
    commit: c3,
    mode: "full",
    memoRootDir: sharedMemoDir,
    freezeMemory: true,
    provider,
    model,
    rpm,
    dest: join(studyDir, "c3-full"),
  });

  // Step 7: Save artifacts & append to eval/real-repos/results.md
  const learningTokens = trainC1.totalTokens + trainC2.totalTokens;
  const bothPass =
    armA.reportedPassed && armA.hiddenPassed && armB.reportedPassed && armB.hiddenPassed;
  const tokenDeltaPct =
    bothPass && armA.totalTokens > 0
      ? `${(((armB.totalTokens - armA.totalTokens) / armA.totalTokens) * 100).toFixed(1)}%`
      : "—";

  const report = {
    repository: "ljharb/qs",
    provider,
    model,
    rpm,
    studyDir,
    train: [trainC1, trainC2],
    distilledRules: rules,
    heldOutC3: { armA, armB, tokenDeltaPct, learningTokens },
  };

  fs.mkdirSync(resolve("eval/artifacts"), { recursive: true });
  fs.writeFileSync(resolve("eval/artifacts/qs-transfer.json"), JSON.stringify(report, null, 2), "utf8");

  const armAStr = `${armA.reportedPassed && armA.hiddenPassed ? "pass" : "fail"}, ${armA.totalTokens} tokens (${armA.turns} turns)`;
  const armBStr = `${armB.reportedPassed && armB.hiddenPassed ? "pass" : "fail"}, ${armB.totalTokens} tokens (${armB.turns} turns)`;
  const ruleDelivered = armB.rulesInjected > 0 ? "yes" : "no";
  const row = `| ljharb/qs | [${c3.sha.slice(0, 7)}](https://github.com/ljharb/qs/commit/${c3.sha}) | ${armAStr} | ${armBStr} | ${ruleDelivered} | ${tokenDeltaPct} | ${learningTokens} | — |`;

  const resultsPath = resolve("eval/real-repos/results.md");
  const existing = fs.readFileSync(resultsPath, "utf8");
  const updated = existing.replace(
    /(\| vercel\/ms[^\n]*\n)/,
    `$1${row}\n`,
  );
  fs.writeFileSync(resultsPath, updated, "utf8");
  console.log("Saved eval/artifacts/qs-transfer.json and updated eval/real-repos/results.md");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
