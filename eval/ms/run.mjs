import { createHarness } from "../../dist/core/harness.js";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { resolve } from "node:path";
import { parse } from "acorn";
const base = "fe0bae301a6c41f68a01595658a4f4f0dcba0e84",
  fix = "2669f23e99be0bb6b65d365151884de52434301c";
const lab = resolve(process.argv[3] || "dist/ms-lab");
const mocha = fileURLToPath(
  new URL("./node_modules/mocha/bin/mocha.js", import.meta.url),
);
const study = resolve(process.argv[4] || "dist/ms-cost");
fs.mkdirSync(study, { recursive: true });
process.chdir(study);
const git = (...args) =>
  execFileSync("git", ["-C", lab, ...args], { encoding: "utf8" });
const source = git("show", base + ":index.js");
const model = "qwen3.5:9b",
  provider = "ollama";
const phase = process.argv[2];
const put = (path, data) => fs.writeFileSync(path, data);
const get = (p) => fs.readFileSync(p, "utf8");
const score = (dir, cmd, args) => {
  const x = spawnSync(process.execPath, [cmd, ...args], {
    cwd: dir,
    encoding: "utf8",
    timeout: 7000,
  });
  return {
    stdout: x.stdout || "",
    stderr: x.stderr || "",
    exitCode: x.status ?? 1,
  };
};
const suite = (dir) =>
  score(dir, mocha, ["--reporter", "dot", "regression.js"]);
if (phase === "repro") {
  for (const sha of [base, fix]) {
    fs.mkdirSync(sha, { recursive: true });
    put(sha + "/package.json", git("show", sha + ":package.json"));
    put(sha + "/index.js", git("show", sha + ":index.js"));
    put(sha + "/regression.js", git("show", fix + ":tests.js"));
    if (!fs.existsSync(sha + "/node_modules"))
      fs.symlinkSync(resolve(mocha, "../../../"), sha + "/node_modules", "dir");
    const baseline = suite(sha);
    if (!baseline.stdout.includes(sha === base ? "46 passing" : "47 passing"))
      throw Error(baseline.stdout + baseline.stderr);
    console.log(sha, baseline.stdout);
  }
  process.exit();
}
const ast = (s) => {
  let n = 0;
  const data = JSON.stringify(parse(s, { ecmaVersion: "latest" }), (k, v) => {
    if (k === "start" || k === "end") return undefined;
    if (v?.regex) {
      n++;
      return "REGEX";
    }
    return v;
  });
  if (n !== 1) throw Error("Only the duration regex may change");
  return data;
};
const results = [];
async function run(id, input, expected, memory = false) {
  const dir = resolve(id);
  fs.mkdirSync(dir);
  execFileSync("tar", ["-xf", "-", "-C", dir], {
    input: execFileSync("git", ["-C", lab, "archive", base]),
  });
  fs.symlinkSync(resolve(mocha, "../../../"), dir + "/node_modules", "dir");
  const memo = dir + "/.pi-memo";
  fs.mkdirSync(memo, { recursive: true });
  if (memory) fs.copyFileSync("approved.md", memo + "/rules.md");
  const file = dir + "/index.js";
  const probe =
    'const parse=require("./index.js");const actual=parse(' +
    JSON.stringify(input) +
    ");if(actual!==" +
    expected +
    '){console.error("Error: duration parsing failed\\nactual "+actual+" for ' +
    input +
    " expected " +
    expected +
    '");process.exit(1)}console.log("PASS")';
  const test = () => {
    const result = score(dir, "-e", [probe]);
    if (result.exitCode !== 0) return result;
    const tests = score(dir, mocha, ["--reporter", "dot", "tests.js"]);
    if (tests.exitCode !== 0)
      return {
        ...tests,
        stdout:
          tests.stdout.split(" at Assertion")[0].slice(0, 650) +
          "\nPreserve single digit integers and leading-dot decimals.",
      };
    return tests;
  };
  if (test().exitCode === 0) throw Error("Expected baseline failure");
  let checks = 0;
  const edits = [];
  const executor = {
    rootDir: dir,
    kind: "local",
    dispose: async () => {},
    async readFile(path) {
      if (
        !["index.js", "package.json", "tests.js"].includes(
          path.replace(/^\.\//, ""),
        )
      )
        throw Error("Only source, manifest and tests available");
      return get(resolve(dir, path));
    },
    async writeFile(path, data) {
      if (
        !["index.js", "./index.js"].includes(path) ||
        data.length > 10000 ||
        ast(data) !== ast(source)
      )
        throw Error("Only the parser regex in index.js may change");
      put(file, data);
      edits.push(test().exitCode === 0);
    },
    async exec() {
      checks++;
      return test();
    },
  };
  const prompt =
    (phase === "train"
      ? String.raw`Call check first, then read. Hint: after the optional minus, allow zero or more digits before the optional dot. Use edit to replace the exact substring \d?\. with \d*\. only. `
      : "") +
    "Repair duration parsing in index.js. " +
    input +
    " must yield " +
    expected +
    " ms. Limit reads to lines 48–62 (offset 48, limit 15). Change only the numeric part of the existing regex using a short exact edit. Preserve existing behavior including 1ms and -.5h. Verify with check and finish briefly.";
  const config = {
    rootDir: dir,
    model,
    provider,
    mode: "full",
    maxTurns: 9,
    contextBudget: 100000,
    rpm: 200,
    verifyCmd: "probe",
    checksOnly: true,
    executor,
    onEvent: (e) => {
      if (
        ["tool_start", "tool_call", "turn_start", "rule_injected"].includes(
          e.type,
        )
      )
        console.log(id, e.type, e.turn ?? "", e.toolName ?? "");
    },
  };
  const r = await createHarness(config).run(
    prompt,
    AbortSignal.timeout(240000),
  );
  put(dir + "/regression.js", git("show", fix + ":tests.js"));
  const outcome = suite(dir);
  const row = {
    id,
    input,
    prompt,
    memory,
    turns: r.turns,
    tools: r.toolCalls,
    checks,
    edits,
    tokens: r.totalTokens,
    ms: r.durationMs,
    verification: r.verification,
    outcome: r.outcome,
    rules: r.rulesInjected,
    suite: outcome,
    patch: get(file)
      .split("\n")
      .find((x) => x.includes("var match")),
  };
  results.push(row);
  put("coached-" + phase + ".json", JSON.stringify(results, null, 2));
  console.log(id, row.tokens, row.verification, row.suite.exitCode);
  if (phase === "train") {
    fs.mkdirSync("coached/.pi-memo", { recursive: true });
    if (outcome.exitCode || r.verification !== "verified")
      throw Error("Unverified training run. Inspect " + dir);
    fs.appendFileSync(
      "coached/.pi-memo/episodes.jsonl",
      get(memo + "/episodes.jsonl"),
    );
    fs.copyFileSync(file, "coached/index.js");
    fs.copyFileSync(dir + "/package.json", "coached/package.json");
  }
}
if (phase === "train") {
  await run("coached1", "-10.5h", -37800000);
  await run("coached2", "-12.25m", -735000);
}

if (phase === "evaluate") {
  const { consolidate } = await import("../../dist/studio.js");
  const config = { rootDir: resolve("coached"), provider, model };
  const draft = await consolidate(config);
  if (draft.length !== 1 || !draft[0].paths?.includes("index.js"))
    throw Error("Expected one scoped candidate");
  await consolidate(config);
  console.log(draft[0]);
  fs.copyFileSync("coached/.pi-memo/candidates.md", "approved.md");
  await run("off", "-123.75s", -123750);
  await run("on", "-123.75s", -123750, true);
}
if (phase === "reverse") {
  await run("on2", "-42.25m", -2535000, true);
  await run("off2", "-42.25m", -2535000);
}
