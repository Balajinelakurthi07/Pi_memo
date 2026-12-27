import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { getProvider } from "../../dist/providers/registry.js";
import { COMMITS } from "./verify-commits.mjs";

const REPO = resolve("dist/marked-lab");
const DEPS = resolve("dist/marked-lab/node_modules");
const STUDY_DIR = resolve("dist/marked-study-Cpj9ao");
const SHARED_MEMO = join(STUDY_DIR, "shared-memo");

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
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", `${commit.sha}^`], {
    maxBuffer: 50 * 1024 * 1024,
  });
  execFileSync("tar", ["-xf", "-", "-C", dest], {
    input: archive,
    maxBuffer: 50 * 1024 * 1024,
  });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  fs.writeFileSync(join(dest, commit.testFile), commit.testContent, "utf8");
  const build = spawnSync("npm", ["run", "build:esbuild"], { cwd: dest, encoding: "utf8", timeout: 30_000 });
  if (build.status !== 0) {
    throw new Error(`Initial build:esbuild failed for ${commit.id}: ${build.stderr}`);
  }
}

function runReportedTest(dir, testFile) {
  const r = spawnSync(process.execPath, ["--test", testFile], { cwd: dir, encoding: "utf8", timeout: 30_000 });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-600) };
}

function runHiddenCheck(dir, script) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: dir, encoding: "utf8", timeout: 15_000 });
  return { exitCode: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || "" };
}

async function runArm({ label, commit, mode, memoRootDir, provider, model, rpm, dest }) {
  prepareWorkspace(commit, dest);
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
    freezeMemory: true,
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
  const reportedAfter = runReportedTest(dest, commit.testFile);
  const hiddenAfter = runHiddenCheck(dest, commit.hiddenCheck);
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
  };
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

  // 1. Distill directly from the 3 already-saved episodes in shared-memo/.pi-memo/episodes.jsonl
  const rules = await distillRulesFromEpisodes({
    rootDir: SHARED_MEMO,
    fastModel: { provider, id: model },
    apiKey,
    streamFn: adapter.streamFn,
    minOccurrences: 2,
  });

  const rulesMd = renderRulesMarkdown(rules);
  fs.writeFileSync(join(SHARED_MEMO, ".pi-memo", "candidates.md"), rulesMd, "utf8");
  fs.writeFileSync(join(SHARED_MEMO, ".pi-memo", "rules.md"), rulesMd, "utf8");
  console.log("=== DISTILLED RULES.MD ===");
  console.log(rulesMd);

  if (rules.length === 0) {
    throw new Error("Expected at least 1 distilled rule from the 3 verified episodes!");
  }

  // 2. Re-run ONLY HeldOut (b1e75d6) side-by-side
  const heldOut = COMMITS[3];
  const armA = await runArm({
    label: "HeldOut-NoRules",
    commit: heldOut,
    mode: "compaction",
    memoRootDir: join(STUDY_DIR, "heldout-norules-memo-v2"),
    provider,
    model,
    rpm,
    dest: join(STUDY_DIR, "heldout-norules-v2"),
  });

  const armB = await runArm({
    label: "HeldOut-WithRules",
    commit: heldOut,
    mode: "full",
    memoRootDir: SHARED_MEMO,
    provider,
    model,
    rpm,
    dest: join(STUDY_DIR, "heldout-withrules-v2"),
  });

  const prev = JSON.parse(fs.readFileSync(resolve("eval/artifacts/marked-transfer.json"), "utf8"));
  const learningTokens = prev.train.reduce((sum, r) => sum + r.totalTokens, 0);
  const bothPass = armA.reportedPassed && armA.hiddenPassed && armB.reportedPassed && armB.hiddenPassed;
  const tokenDeltaPct =
    bothPass && armA.totalTokens > 0
      ? `${(((armB.totalTokens - armA.totalTokens) / armA.totalTokens) * 100).toFixed(1)}%`
      : "—";

  const updatedReport = {
    ...prev,
    distilledRules: rules,
    heldOut: { armA, armB, tokenDeltaPct, learningTokens },
  };
  fs.writeFileSync(resolve("eval/artifacts/marked-transfer.json"), JSON.stringify(updatedReport, null, 2), "utf8");

  const armAStr = `${armA.reportedPassed && armA.hiddenPassed ? "pass" : "fail"}, ${armA.totalTokens} tokens (${armA.turns} turns)`;
  const armBStr = `${armB.reportedPassed && armB.hiddenPassed ? "pass" : "fail"}, ${armB.totalTokens} tokens (${armB.turns} turns)`;
  const ruleDelivered = armB.rulesInjected > 0 ? "yes" : "no";
  const row = `| markedjs/marked | [${heldOut.sha.slice(0, 7)}](https://github.com/markedjs/marked/commit/${heldOut.sha}) | ${armAStr} | ${armBStr} | ${ruleDelivered} | ${tokenDeltaPct} | ${learningTokens} | — |`;

  const resultsPath = resolve("eval/real-repos/results.md");
  const existing = fs.readFileSync(resultsPath, "utf8");
  fs.writeFileSync(resultsPath, existing.replace(/(\| vercel\/ms[^\n]*\n)/, `$1${row}\n`), "utf8");
  console.log("Saved eval/artifacts/marked-transfer.json and updated eval/real-repos/results.md");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
