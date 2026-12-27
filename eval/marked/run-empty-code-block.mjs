import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { getProvider } from "../../dist/providers/registry.js";

const REPO = resolve("dist/marked-lab");
const DEPS = resolve("dist/marked-lab/node_modules");
const SHARED_MEMO = resolve("dist/marked-study-Cpj9ao/shared-memo");
const LEARNING_TOKENS = 510223;

const HELD_OUT = {
  id: "EmptyCodeBlock",
  sha: "23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c",
  title: "fix: do not add a newline to an empty code block (#4073)",
  testFile: "test/unit/empty_code_block.test.js",
  testContent: `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marked } from '../../lib/marked.esm.js';

describe('empty code block', () => {
  it('does not add a newline to an empty code block', () => {
    assert.strictEqual(marked.parse('\`\`\`\\n\`\`\`'), '<pre><code></code></pre>\\n');
    assert.strictEqual(marked.parse('\`\`\`\`js\\n\`\`\`\`'), '<pre><code class="language-js"></code></pre>\\n');
    assert.strictEqual(marked.parse('\`\`\`\\nx\\n\`\`\`'), '<pre><code>x\\n</code></pre>\\n');
    assert.strictEqual(marked.parse('\`\`\`'), '<pre><code></code></pre>\\n');
  });
});
`,
  hiddenCheck: `
    import assert from 'node:assert/strict';
    import { marked } from './lib/marked.esm.js';
    assert.strictEqual(marked.parse('~~~python\\n~~~'), '<pre><code class="language-python"></code></pre>\\n');
    assert.strictEqual(marked.parse('~~~\\nhi\\n~~~'), '<pre><code>hi\\n</code></pre>\\n');
    console.log('HIDDEN_PASS');
  `,
};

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

function exportTree(ref, dest) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  fs.writeFileSync(join(dest, HELD_OUT.testFile), HELD_OUT.testContent, "utf8");
  const build = spawnSync("npm", ["run", "build:esbuild"], { cwd: dest, encoding: "utf8", timeout: 30_000 });
  if (build.status !== 0) throw new Error(`build:esbuild failed: ${build.stderr}`);
}

function runReportedTest(dir) {
  const r = spawnSync(process.execPath, ["--test", HELD_OUT.testFile], { cwd: dir, encoding: "utf8", timeout: 30_000 });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-500) };
}

function runHiddenCheck(dir) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", HELD_OUT.hiddenCheck], {
    cwd: dir,
    encoding: "utf8",
    timeout: 15_000,
  });
  return { exitCode: r.status ?? 1, stderr: r.stderr || "" };
}

function verifyCommit() {
  const tmp = fs.mkdtempSync(resolve("dist/marked-verify-23b1706-"));
  try {
    const parent = join(tmp, "parent");
    const fixed = join(tmp, "fixed");
    exportTree(`${HELD_OUT.sha}^`, parent);
    exportTree(HELD_OUT.sha, fixed);
    const pTest = runReportedTest(parent);
    const fTest = runReportedTest(fixed);
    const pHid = runHiddenCheck(parent);
    const fHid = runHiddenCheck(fixed);
    console.log(
      `VERIFY ${HELD_OUT.sha.slice(0, 7)}: parentTest=${pTest.exitCode} fixedTest=${fTest.exitCode} parentHidden=${pHid.exitCode} fixedHidden=${fHid.exitCode}`,
    );
    if (pTest.exitCode === 0 || fTest.exitCode !== 0 || pHid.exitCode === 0 || fHid.exitCode !== 0) {
      throw new Error("Verification failed for 23b1706");
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function runArmWithRetries({ label, mode, memoRootDir, provider, model, rpm, destBase }) {
  const maxAttempts = 3;
  let result;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const dest = `${destBase}-try${attempt}`;
    exportTree(`${HELD_OUT.sha}^`, dest);
    const prompt =
      `Fix the reported bug in src/ ("${HELD_OUT.title}"). ` +
      `The failing test is in ${HELD_OUT.testFile} (run with \`node --test ${HELD_OUT.testFile}\`). ` +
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
      maxTurns: 25,
      rpm,
      verifyCmd: `node --test ${HELD_OUT.testFile}`,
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
    const hiddenAfter = runHiddenCheck(dest);
    const lastErrMsg = [...res.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.stopReason === "error")?.errorMessage;

    result = {
      label,
      commit: HELD_OUT.sha,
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
  verifyCommit();

  const provider = process.env.PI_MEMO_PROVIDER || "openai-compat";
  const model = process.env.PI_MEMO_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b";
  const rpm = Number(process.env.PI_MEMO_RPM) || 20;
  const adapter = getProvider(provider);
  if (adapter.requiresApiKey && !adapter.getApiKey()) {
    throw new Error(`Missing API key for provider "${provider}".`);
  }

  const studyDir = fs.mkdtempSync(resolve("dist/marked-ecb-"));
  const emptyMemo = join(studyDir, "norules-memo");
  fs.mkdirSync(join(emptyMemo, ".pi-memo"), { recursive: true });
  fs.writeFileSync(join(emptyMemo, ".pi-memo", "rules.md"), "# Pi-Memo Learned Rules\n\nNo distilled rules yet.\n", "utf8");

  const armA = await runArmWithRetries({
    label: "HeldOut-NoRules",
    mode: "full",
    memoRootDir: emptyMemo,
    provider,
    model,
    rpm,
    destBase: join(studyDir, "norules"),
  });

  const armB = await runArmWithRetries({
    label: "HeldOut-WithRules",
    mode: "full",
    memoRootDir: SHARED_MEMO,
    provider,
    model,
    rpm,
    destBase: join(studyDir, "withrules"),
  });

  const bothPass = armA.reportedPassed && armA.hiddenPassed && armB.reportedPassed && armB.hiddenPassed;
  const savedTokens = armA.totalTokens - armB.totalTokens;
  const tokenDeltaPct =
    bothPass && armA.totalTokens > 0 && armB.rulesInjected > 0
      ? `${(((armB.totalTokens - armA.totalTokens) / armA.totalTokens) * 100).toFixed(1)}%`
      : "—";
  const breakEvenTasks =
    bothPass && armB.rulesInjected > 0 && savedTokens > 0 ? Math.ceil(LEARNING_TOKENS / savedTokens) : "—";

  const report = {
    repository: "markedjs/marked",
    commit: HELD_OUT.sha,
    provider,
    model,
    rpm,
    maxTurns: 25,
    studyDir,
    learningTokens: LEARNING_TOKENS,
    armA,
    armB,
    savedTokens,
    tokenDeltaPct,
    breakEvenTasks,
  };
  fs.mkdirSync(resolve("eval/artifacts"), { recursive: true });
  fs.writeFileSync(join(studyDir, "results.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(
    `FINAL: armA=${armA.reportedPassed && armA.hiddenPassed ? "PASS" : "FAIL"} ${armA.totalTokens}tok/${armA.turns}t | ` +
      `armB=${armB.reportedPassed && armB.hiddenPassed ? "PASS" : "FAIL"} ${armB.totalTokens}tok/${armB.turns}t (rules=${armB.rulesInjected}) | ` +
      `delta=${tokenDeltaPct} | breakEven=${breakEvenTasks}`,
  );
}

export { verifyCommit, exportTree, runReportedTest, runHiddenCheck, HELD_OUT };
if (process.argv[1] === import.meta.filename) main().catch((err) => {
  console.error(err);
  process.exit(1);
});
