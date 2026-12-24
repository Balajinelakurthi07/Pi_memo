import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { utility, feedback, restore } from "../dist/memory/utility.js";
import { parseRulesMarkdown } from "../dist/memory/retriever.js";
import { renderRulesMarkdown } from "../dist/memory/pattern-distiller.js";
const rootDir = await mkdtemp(join(tmpdir(), "pi-review-"));
const demo = process.argv.includes("--studio");
try {
	await mkdir(join(rootDir, ".pi-memo"));
	const md = renderRulesMarkdown([
		{
			id: "R-01",
			triggerStack: ["node"],
			triggerKeywords: ["invoice"],
			diagnosis: "The invoice tests need a populated fixture cache.",
			prescription: "Reuse the cached invoice snapshots before testing totals.",
			confidence: 0.8,
			sourceEpisodeIds: ["fixture-a", "fixture-b"],
		},
	]);
	const [rule] = parseRulesMarkdown(md);
	await writeFile(join(rootDir, ".pi-memo/rules.md"), md);
	const state = () => utility(rootDir, rule);
	let compareRule;
	const run = async (pass, expected = true) => {
		const text = pass
			? "The cached snapshots match the invoice fixture."
			: "The cached snapshot uses the previous tax rate. Reusing it produced the wrong total.";
		const result = await createHarness({
			rootDir,
			compareRule,
			mode: "full",
			model: "scripted",
			provider: "scripted",
			verifyCmd: "node check.cjs",
			maxVerificationRetries: 0,
			streamFn: createMockStreamFn([
				{ role: "assistant", timestamp: Date.now(), content: [{ type: "text", text }], stopReason: "stop" },
			]),
		}).run("Check invoice totals against the cached snapshot.");
		assert.equal(result.rulesInjected, expected ? 1 : 0);
		assert.equal(result.verification, pass ? "verified" : "failed");
		return result.sessionPath.slice(-14, -6);
	};
	const example = async (ok, expected) => {
		await writeFile(join(rootDir, "cache.json"), JSON.stringify({ tax: ok ? 10 : 5 }));
		await writeFile(
			join(rootDir, "check.cjs"),
			'require("node:assert/strict").equal(100+require("./cache.json").tax,110)',
		);
		return run(ok, expected);
	};
	const a = await example(true),
		b = await example(false),
		c = await example(false);
	const { revision, unknown } = await state();
	assert.equal(unknown, 3);
	if (demo) {
		console.log(rootDir);
	} else {
		const rate = (id, val) => feedback(rootDir, rule, revision, id, val);
		await rate(a, "helpful");
		assert.ok((await state()).weight > 1);
		await rate(a, "uncertain");
		assert.equal((await state()).weight, 1);
		await rate(b, "harmful");
		await rate(b, "harmful");
		assert.equal((await state()).harmful, 1);
		assert.equal((await state()).status, "review");
		await rate(c, "harmful");
		assert.equal((await state()).status, "retired");
		await example(true, false);
		assert.equal((await state()).seen, 3);
		await assert.rejects(rate("aaaaaaaa", "helpful"));
		await restore(rootDir, rule, revision);
		await assert.rejects(rate(a, "helpful"));
		assert.equal((await state()).seen, 0);
		await example(true);
		assert.equal((await state()).seen, 1);
		compareRule = async ({ ruleId }) => {
			assert.equal(ruleId, "R-01");
			const cache = JSON.parse(await readFile(join(rootDir, "cache.json"), "utf8"));
			return { withRule: 100 + cache.tax === 110, withoutRule: 100 + 10 === 110 };
		};
		await example(true);
		assert.equal((await state()).harmful, 0);
		await example(false);
		await example(false);
		assert.equal((await state()).status, "retired");
		await example(true, false);
		console.log(
			"PASS · unknown, helpful, corrected rating, deduplication, retirement, stale feedback and restoration",
		);
	}
} finally {
	if (!demo) await rm(rootDir, { recursive: true, force: true });
}
