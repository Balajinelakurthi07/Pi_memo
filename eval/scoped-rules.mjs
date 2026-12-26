import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { renderRulesMarkdown } from "../dist/memory/pattern-distiller.js";
import { createRuleRetriever } from "../dist/memory/retriever.js";

const rootDir = await mkdtemp(join(tmpdir(), "pi-scope-"));
const file = "payments/capture.ts";
const rule = {
  id: "R-01",
  triggerStack: ["node"],
  triggerKeywords: ["rounding"],
  confidence: 1,
  sourceEpisodeIds: [],
  diagnosis: "Precision",
  prescription: "Use Money.",
  paths: ["payments/**"],
};
const call = (id, name, path) => ({
  role: "assistant",
  timestamp: Date.now(),
  stopReason: "toolUse",
  content: [
    { type: "toolCall", id, name, arguments: { path, content: "updated" } },
  ],
});
const done = {
  role: "assistant",
  timestamp: Date.now(),
  stopReason: "stop",
  content: [{ type: "text", text: "Done" }],
};
try {
  await mkdir(join(rootDir, ".pi-memo"));
  await mkdir(join(rootDir, "payments"));
  await writeFile(join(rootDir, file), "original");
  await writeFile(join(rootDir, "other.ts"), "other");
  await writeFile(join(rootDir, "package.json"), "{}");
  const other = [2, 3, 4, 5].map((id) => ({
    ...rule,
    id: "R-0" + id,
    paths: undefined,
    triggerKeywords: ["invoice"],
    prescription: "Advice " + id,
  }));
  await writeFile(
    join(rootDir, ".pi-memo/rules.md"),
    renderRulesMarkdown([rule, ...other]),
  );
  async function capture(actions) {
    const mock = createMockStreamFn([...actions, done]);
    const prompts = [];
    const streamFn = (model, context, options) => {
      prompts.push(context.systemPrompt);
      return mock(model, context, options);
    };
    await createHarness({
      rootDir,
      mode: "full",
      provider: "scripted",
      model: "scripted",
      streamFn,
      verifyCmd: "node -e 'process.exit(0)'",
    }).run("Fix the one-cent discrepancy");
    return prompts;
  }
  const prompts = await capture([
    call("a", "read", file),
    call("b", "read", "other.ts"),
  ]);
  assert.deepEqual(
    prompts.map((p) => p.includes("Use Money.")),
    [false, true, false],
  );
  const direct = await capture([call("c", "write", file)]);
  assert.match(direct[1], /Use Money/);
  assert.equal(await readFile(join(rootDir, file), "utf8"), "original");
  await capture([call("d", "write", file), call("e", "write", file)]);
  assert.equal(await readFile(join(rootDir, file), "utf8"), "updated");
  const retrieve = createRuleRetriever({
    rootDir,
    repoStack: ["node"],
    taskPrompt: "invoice rounding",
    activePaths: () => [file],
  });
  const result = await retrieve({
    context: {
      systemPrompt: "",
      messages: [
        { role: "toolResult", isError: true, content: [{ text: "invoice" }] },
      ],
    },
  });
  assert.equal(result.context.systemPrompt.match(/^- \[R-/gm).length, 3);
  assert.match(result.context.systemPrompt, /Use Money/);
  await writeFile(
    join(rootDir, ".pi-memo/rules.md"),
    renderRulesMarkdown([{ ...rule, prescription: "Run npm run missing." }]),
  );
  const stale = await capture([call("f", "read", file)]);
  assert.ok(stale.every((prompt) => !prompt.includes("npm run missing")));
  console.log(
    "PASS stale withholding, scoped read, unrelated file, direct write deferral and retry, shared three-rule limit",
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
