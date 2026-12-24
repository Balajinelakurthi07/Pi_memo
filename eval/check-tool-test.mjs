import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { createHarness } from "../dist/core/harness.js";
const rootDir = await mkdtemp(join(tmpdir(), "pi-check-"));
try {
	const observed = [];
	const executor = {
		kind: "local",
		rootDir,
		async dispose() {},
		async exec(command) {
			observed.push(command);
			return { exitCode: 0, stdout: "PASS", stderr: "" };
		},
	};
	const mock = createMockStreamFn([
		{
			role: "assistant",
			timestamp: Date.now(),
			stopReason: "toolUse",
			content: [{ type: "toolCall", id: "fixed", name: "check", arguments: {} }],
		},
		{
			role: "assistant",
			timestamp: Date.now(),
			stopReason: "stop",
			content: [{ type: "text", text: "Checked." }],
		},
	]);
	const offered = [];
	const run = await createHarness({
		rootDir,
		executor,
		checksOnly: true,
		verifyCmd: "npm test",
		mode: "full",
		provider: "scripted",
		model: "scripted",
		streamFn: (model, ctx, opts) => {
			offered.push(ctx.tools.map((t) => t.name));
			return mock(model, ctx, opts);
		},
	}).run("Check this project");
	assert.ok(offered.length >= 2);
	for (const tools of offered) assert.deepEqual(tools, ["read", "write", "edit", "check"]);
	assert.ok(observed.length >= 2);
	assert.ok(observed.every((cmd) => cmd === "npm test"));
	assert.equal(run.verification, "verified");
	console.log("PASS · only the fixed test is exposed and the final gate runs independently");
} finally {
	await rm(rootDir, { recursive: true, force: true });
}
