// Run after npm run build. Model responses are scripted. Tools and tests run locally.
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const text = value => ({ type: "text", text: value });
const call = (id, name, args) => ({ type: "toolCall", id, name, arguments: args });
const path = "cart.mjs";
const turns = [
  call("read-cart", "read", { path }),
  text("Done. The cart total is correct."),
  call("fix-cart", "edit", { path, oldText: "price + quantity", newText: "price * quantity" }),
  text("I changed the formula to multiply price by quantity."),
].map(block => ({
  role: "assistant", content: [block], provider: "script", model: "scripted-demo",
  stopReason: block.type === "text" ? "stop" : "toolUse", timestamp: Date.now(),
}));

for (const mode of ["baseline", "guards"]) {
  const rootDir = await mkdtemp(join(tmpdir(), "pi-cart-"));
  await writeFile(join(rootDir, path), "export const total = (price, quantity) => price + quantity;\n");
  await writeFile(join(rootDir, "test.mjs"), `import { total } from "./cart.mjs";
if (total(10, 3) !== 30) {
  console.error("Three $10 items should cost $30. Got $" + total(10, 3));
  process.exit(1);
}
`);
  const result = await createHarness({
    rootDir, mode, provider: "script", model: "scripted-demo",
    streamFn: createMockStreamFn(turns), verifyCmd: "node test.mjs",
  }).run("Fix the shopping cart total for multiple items.");
  const check = spawnSync(process.execPath, ["test.mjs"], { cwd: rootDir });
  assert.equal(check.status, mode === "guards" ? 0 : 1);
  assert.equal(result.verificationRetries, mode === "guards" ? 1 : 0);
  console.log(mode, "independent test", check.status === 0 ? "PASS" : "FAIL", result.sessionPath);
}
