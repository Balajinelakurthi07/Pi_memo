import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const [dateDir, validatorDir] = process.argv.slice(2).map(path => resolve(path));
assert.ok(dateDir && validatorDir, "Pass the date-fns and validator.js study directories");
const model = "nvidia/nemotron-3.5-lightning-30b-a3b";
const configs = [
  { repository: "date-fns/date-fns", dir: dateDir, issue: 4665, scoring: "eval/date-fns/score-patches.mjs", ledger: "work/.pi-memo/learning.jsonl" },
  { repository: "validatorjs/validator.js", dir: validatorDir, issue: 2502, scoring: "eval/validator/hidden.mjs", ledger: "learning/.pi-memo/learning.jsonl" },
];

for (const study of configs) {
  const rows = JSON.parse(fs.readFileSync(join(study.dir, "results.json"), "utf8"));
  const arms = ["off", "on"].map(arm => rows.findLast(row => row.issue === study.issue && row.arm === arm));
  if (arms.some(arm => !arm)) {
    console.log(JSON.stringify({ repository: study.repository, model, complete: false }));
    continue;
  }
  const [without, withRule] = arms;
  assert.equal(without.prompt, withRule.prompt);
  const score = spawnSync(process.execPath, [study.scoring, study.dir], { encoding: "utf8" });
  assert.equal(score.status, 0, score.stderr);
  const hidden = JSON.parse(fs.readFileSync(join(study.dir, "hidden-results.json"), "utf8"));
  const bothPass = arms.every(row => row.before.exitCode !== 0 && row.after.exitCode === 0 &&
    row.sourceChanged && row.verification === "verified" && row.tokens > 0) &&
    hidden.length === 2 && hidden.every(row => row.failed === 0);
  const injected = row => row.events.some(event => event.type === "rule_injected");
  const learning = fs.readFileSync(join(study.dir, study.ledger), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
  const knownLearningTokens = rows.filter(row => row.arm === "train").reduce((n, row) => n + row.tokens, 0) +
    learning.reduce((n, row) => n + (row.tokens ?? 0), 0);
  const delta = without.tokens - withRule.tokens;
  console.log(JSON.stringify({
    repository: study.repository, model, issue: study.issue, bothPass,
    without: without.tokens, withRule: withRule.tokens, ruleInjected: injected(withRule),
    ruleAbsentInControl: !injected(without), knownLearningTokens,
    eligible: bothPass && !injected(without) && injected(withRule) && delta > 0,
    grossTokenSaving: bothPass && !injected(without) && injected(withRule) ? delta : null,
    hidden: hidden.map(({ arm, passed, failed }) => ({ arm, passed, failed })),
  }));
}
