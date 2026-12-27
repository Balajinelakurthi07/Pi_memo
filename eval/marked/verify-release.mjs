import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  verifyCommit,
  exportTree,
  runReportedTest,
  runHiddenCheck,
  HELD_OUT,
} from "./run-empty-code-block.mjs";

const pair = JSON.parse(
  fs.readFileSync(new URL("../artifacts/marked-empty-code-block.json", import.meta.url)),
);
const { armA, armB, training, rule } = pair;
const replay = JSON.parse(fs.readFileSync(new URL("../../web/src/data/replay.json", import.meta.url)));
for (const [turns, arm] of [
  [replay.without, armA],
  [replay.withRule, armB],
]) {
  assert.deepEqual(
    turns.map((t) => t.tokens),
    arm.usage.map((u) => u.totalTokens),
  );
  assert.deepEqual(
    turns.flatMap((t) => t.tools.map((call) => call.tool)),
    arm.tools,
  );
}
assert.equal(replay.script, rule.scriptSnapshot["build:esbuild"]);
assert.equal(replay.ast, rule.fileSnapshot["esbuild.config.js"].code);
assert.equal(pair.commit, HELD_OUT.sha);
for (const key of ["prompt", "model", "provider", "sandbox"]) assert.equal(armA[key], armB[key]);
assert.equal(armA.rulesInjected, 0);
assert.equal(armB.rulesInjected, 1);
assert.ok(
  armB.events.some(
    (e) => e.type === "rule_check" && e.status === "matched" && e.id === rule.id && !e.withheld,
  ),
);
assert.ok(
  armB.events.some((e) => e.type === "rule_injection" && e.turn === 1 && e.rules.includes(rule.id)),
);
assert.equal(new Set(training.map((t) => t.commit)).size, 3);
assert.ok(training.every((t) => t.reportedPassed && t.hiddenPassed));
for (const arm of [armA, armB]) {
  assert.equal(arm.outcome, "success");
  assert.equal(arm.turns, arm.usage.length);
  for (const [key, field] of [
    ["input", "inputTokens"],
    ["output", "outputTokens"],
    ["totalTokens", "totalTokens"],
  ])
    assert.equal(
      arm.usage.reduce((sum, u) => sum + u[key], 0),
      arm[field],
    );
  console.log(arm.id, arm.mode, arm.turns, "turns", arm.totalTokens, "tokens");
}
const saved = armA.totalTokens - armB.totalTokens;
const trainingTokens = training.reduce((s, t) => s + t.totalTokens, 0);
console.log({
  saved,
  percent: ((100 * saved) / armA.totalTokens).toFixed(1),
  trainingTokens,
  trainingOnlyProjection: Math.ceil(trainingTokens / saved),
});
if (!process.argv.includes("--patches")) process.exit(0);

assert.equal(
  execFileSync("git", ["-C", "dist/marked-lab", "rev-parse", pair.commit + "^"], {
    encoding: "utf8",
  }).trim(),
  pair.base,
);
verifyCommit();
for (const arm of [armA, armB]) {
  const cwd = fs.mkdtempSync("dist/marked-replay-");
  try {
    exportTree(pair.base, cwd);
    execFileSync("git", ["apply", "-"], { cwd, input: arm.patch });
    execFileSync("npm", ["run", "build:esbuild"], { cwd, stdio: "pipe" });
    assert.equal(runReportedTest(cwd).exitCode, 0);
    assert.equal(runHiddenCheck(cwd).exitCode, 0);
    console.log(arm.id, "PASS reported + hidden");
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
