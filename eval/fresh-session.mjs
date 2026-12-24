// Two scripted histories, real shell and verification, local model distillation and recall.
// Only fixed fixture commands run. Model-generated text is never executed.
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { consolidate } from "../dist/studio.js";
import { createRuleRetriever } from "../dist/memory/retriever.js";

const rootDir = await mkdtemp(join(tmpdir(), "pi-fresh-"));
const config = { rootDir, mode: "full", provider: "ollama", model: "qwen3.5:9b", verifyCmd: "node test.mjs" };
const command = (id, command) => ({
	role: "assistant",
	content: [{ type: "toolCall", name: "bash", id, arguments: { command } }],
	timestamp: Date.now(),
	stopReason: "toolUse",
});
try {
	await writeFile(join(rootDir, "package.json"), JSON.stringify({ scripts: { amber: "node prepare.mjs" } }));
	await writeFile(
		join(rootDir, "prepare.mjs"),
		'import {writeFileSync} from "node:fs";writeFileSync("invoices.ready","ok")',
	);
	await writeFile(
		join(rootDir, "test.mjs"),
		'import {existsSync} from "node:fs";if(!existsSync("invoices.ready")){console.error("Error: invoice snapshots missing");process.exit(1)}',
	);
	for (const task of ["Check invoice snapshots", "Test invoice snapshots after updating totals"]) {
		await rm(join(rootDir, "invoices.ready"), { force: true });
		const streamFn = createMockStreamFn([
			command("a", "node test.mjs"),
			command("b", "npm run amber"),
			{
				role: "assistant",
				content: [{ type: "text", text: "Ready." }],
				timestamp: Date.now(),
				stopReason: "stop",
			},
		]);
		const result = await createHarness({ ...config, streamFn }).run(task);
		assert.equal(result.verification, "verified");
	}
	const drafts = await consolidate(config);
	assert.equal(drafts.length, 1);
	console.log("Draft from", drafts[0].sourceEpisodeIds.length, "episodes:", drafts[0].prescription);
	assert.match(drafts[0].prescription, /npm run amber/);
	const dir = join(rootDir, ".pi-memo");
	// Simulate approval only in this disposable fixture.
	await writeFile(join(dir, "rules.md"), await readFile(join(dir, "candidates.md")));
	const taskPrompt =
		"Before testing invoice snapshots, what is the preparation command? Reply only with the npm command, or UNKNOWN if unsure.";
	for (const stage of ["active", "removed"]) {
		if (stage === "removed") await writeFile(join(rootDir, "package.json"), "{}");
		const retrieve = createRuleRetriever({ rootDir, repoStack: ["node"], taskPrompt });
		const context = { systemPrompt: "You are a coding assistant.", messages: [] };
		const update = await retrieve({
			context,
			model: { provider: config.provider, id: config.model },
			thinkingLevel: "off",
		});
		assert.equal(Boolean(update), stage === "active");
		const response = await fetch("http://127.0.0.1:11434/api/generate", {
			method: "POST",
			body: JSON.stringify({
				model: config.model,
				prompt: taskPrompt,
				system: update?.context.systemPrompt ?? context.systemPrompt,
				stream: false,
				think: false,
				options: { temperature: 0, num_predict: 32, seed: 17 },
			}),
		});
		const data = await response.json();
		console.log(stage, "injected", Boolean(update), "answer", data.response);
		if (stage === "active") assert.match(data.response, /npm run amber/);
	}
} finally {
	await rm(rootDir, { recursive: true, force: true });
}
