import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { evaluateRule } from "../../dist/memory/evaluation.js";
import { createRuleRetriever } from "../../dist/memory/retriever.js";
import { resolve } from "node:path";
const study = resolve(process.argv[2] || "dist/ms-cost");
const read = (file) => fs.readFileSync(resolve(study, file), "utf8");
const training = JSON.parse(read("coached-train.json"));
const learning = read("coached/.pi-memo/learning.jsonl")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const groups = ["evaluate", "reverse"].map((phase) =>
  JSON.parse(read("coached-" + phase + ".json")),
);
const sessions = [...training, ...groups.flat()];
for (const r of sessions) {
  assert.ok(r.tokens > 0);
  const sessions = resolve(study, r.id, ".pi-memo/sessions");
  const events = read(resolve(sessions, fs.readdirSync(sessions)[0]))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const sent = events.findIndex(
    (e) => e.type === "rule_injection" && e.rules.includes("R-01"),
  );
  const edit = events.findIndex(
    (e) => e.type === "tool_call" && ["edit", "write"].includes(e.toolName),
  );
  r.beforeEdit = sent >= 0 && sent < edit;
  const extra = JSON.parse(
    execFileSync(process.execPath, [
      fileURLToPath(new URL("extra.cjs", import.meta.url)),
      resolve(study, r.id),
    ]),
  );
  r.additional = extra.cases - extra.failures.length;
  r.upstream = Number(r.suite.stdout.match(/(\d+) passing/)[1]);
  r.passed =
    r.suite.exitCode === 0 &&
    r.upstream === 47 &&
    r.additional === 80 &&
    r.edits.at(-1) === true;
  r.injected = sent >= 0;
}
const pairs = groups.map((rows) => {
  assert.equal(rows.length, 2);
  const off = rows.find((r) => !r.memory),
    on = rows.find((r) => r.memory);
  assert.equal(off.prompt, on.prompt);
  return { off, on };
});
const probes = [];
for (const [file, expected] of [
  ["index.js", true],
  ["tests.js", false],
  ["package.json", false],
  ["readme.md", false],
  ["", false],
]) {
  const retrieve = createRuleRetriever({
    rootDir: resolve(study, "on"),
    repoStack: ["node"],
    taskPrompt: "Repair duration parsing",
    activePaths: () => (file ? [file] : []),
  });
  const res = await retrieve({ context: { systemPrompt: "", messages: [] } });
  probes.push({
    file,
    expected,
    injected: !!res?.context?.systemPrompt.includes("[R-01]"),
  });
}
const cost = [...training, ...learning].reduce((sum, r) => {
  assert.ok(Number.isSafeInteger(r.tokens));
  return sum + r.tokens;
}, 0);
const report = {
  repository: "vercel/ms",
  revision: "fe0bae301a6c41f68a01595658a4f4f0dcba0e84",
  model: "qwen3.5:9b",
  rule: read("approved.md"),
  learning,
  sessions: sessions.map(
    ({
      id,
      input,
      tokens,
      turns,
      verification,
      upstream,
      additional,
      injected,
      beforeEdit,
      passed,
    }) => ({
      id,
      input,
      tokens,
      turns,
      verification,
      upstream,
      additional,
      injected,
      beforeEdit,
      passed,
    }),
  ),
  probes,
  correctProbes: probes.filter((p) => p.injected === p.expected).length,
  grossTokenDifference: pairs.reduce((total, {off,on}) => total + off.tokens - on.tokens, 0),
  // Compare all spend against running the baseline tasks once each.
  netVsBaselineOnly: -cost - pairs.reduce((total, {on}) => total + on.tokens, 0),
  ...evaluateRule(pairs, cost, false),
};
console.table(report.sessions);
console.log(report);
fs.writeFileSync(
  resolve(study, "report.json"),
  JSON.stringify(report, null, 2) + "\n",
);
