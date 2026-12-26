import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { distillRulesFromEpisodes } from "../dist/memory/pattern-distiller.js";
import { evaluateRule } from "../dist/memory/evaluation.js";

const rootDir = await mkdtemp(join(tmpdir(), "memo-learning-"));
const memo = join(rootDir, ".pi-memo");
const episodes = ["src/payments/a.ts", "src/payments/b.ts"].map(
  (recoveryPath, i) => ({
    id: String(i),
    repoStack: ["node"],
    verification: "verified",
    outcome: "success",
    transitions: [
      {
        resolved: true,
        failedTool: "check",
        errorSignature: "missing invoices",
        rawSnippet: "missing invoices",
        recoveryPath,
        recoveryAction: "edit " + recoveryPath,
      },
    ],
  }),
);
let calls = 0;
const streamFn = async () => {
  calls++;
  return {
    result: async () => ({
      usage: { totalTokens: 42 },
      content: [
        {
          type: "text",
          text: JSON.stringify({
            diagnosis: "Invoice missing",
            prescription: "Prepare invoices",
            triggerKeywords: ["payment", "invoice"],
            confidence: 0.8,
          }),
        },
      ],
    }),
  };
};
const config = {
  rootDir,
  draft: true,
  fastModel: { provider: "test", id: "testing" },
  streamFn,
};
async function draft() {
  await writeFile(
    join(memo, "episodes.jsonl"),
    episodes.map((e) => JSON.stringify(e)).join("\n"),
  );
  return distillRulesFromEpisodes(config);
}
try {
  await mkdir(memo);
  assert.deepEqual((await draft())[0].paths, ["src/payments/**"]);
  await draft();
  assert.equal(calls, 1);
  episodes[1].transitions[0].recoveryAction = "new recovery";
  await draft();
  assert.equal(calls, 2);
  config.fastModel.id = "changed";
  await draft();
  assert.equal(calls, 3);
  const ledger = (await readFile(join(memo, "learning.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line).tokens);
  assert.deepEqual(ledger, [42, 0, 42, 42]);
  const pair = {
    off: { passed: true, tokens: 100, injected: false },
    on: { passed: true, tokens: 70, injected: true },
  };
  const result = evaluateRule([pair, pair], 60, true);
  assert.equal(result.decision, "keep");
  assert.equal(result.breakEven, 14);
  assert.equal(evaluateRule([pair], 60, true).decision, "review");
  pair.on.passed = false;
  assert.equal(evaluateRule([pair], 60, true).decision, "withhold");
  console.log(
    "PASS scope suggestion, cache invalidation, learning ledger, cost and decision policy",
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
