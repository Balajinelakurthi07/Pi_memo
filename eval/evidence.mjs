// Offline demonstration and regression test. No cloud account, repo mutation or model required.
import { strict as assert } from "node:assert";
import { mkdtemp, writeFile, readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { inspectEvidence, pinEvidence } from "../dist/memory/script-check.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "../dist/memory/pattern-distiller.js";
import { createRuleRetriever, parseRulesMarkdown } from "../dist/memory/retriever.js";
const rootDir = await mkdtemp(join(tmpdir(), "pi-evidence-"));
const here = (p) => join(rootDir, p);
const scripts = { prepareData: "npm run seed", seed: "node seed.mjs", other: "node other.mjs" };
const src = 'import {writeFileSync} from "node:fs"; writeFileSync("out","ready");';
const call = (id, command) => ({
	role: "assistant",
	stopReason: "toolUse",
	timestamp: Date.now(),
	content: [{ type: "toolCall", id, name: "bash", arguments: { command } }],
});
const reply = (text) => ({
	role: "assistant",
	content: [{ type: "text", text }],
	timestamp: Date.now(),
	stopReason: "stop",
});
const advice = {
	confidence: 0.9,
	diagnosis: "Invoice data missing",
	triggerKeywords: ["invoice", "dataset"],
	prescription: "Use npm run prepareData before invoice tests.",
};
const distill = () =>
	distillRulesFromEpisodes({
		rootDir,
		draft: true,
		fastModel: { id: "scripted", provider: "scripted" },
		streamFn: createMockStreamFn([reply(JSON.stringify(advice))]),
	});
try {
	await writeFile(here("package.json"), JSON.stringify({ scripts }));
	await writeFile(
		here("test.mjs"),
		'import {existsSync,readFileSync} from "node:fs";if(!existsSync("out")||readFileSync("out","utf8")!=="ready"){console.error("Error: invoice dataset absent");process.exit(1)}',
	);
	await writeFile(here("seed.mjs"), src);
	const config = {
		rootDir,
		mode: "full",
		model: "scripted",
		provider: "scripted",
		verifyCmd: "node test.mjs",
	};
	console.log("Scripted model · real npm recovery and independent verification");
	for (const n of [1, 2]) {
		await rm(here("out"), { force: true });
		const run = await createHarness({
			...config,
			streamFn: createMockStreamFn([
				call("a", "node test.mjs"),
				call("b", "npm run prepareData"),
				reply("Recovered"),
			]),
		}).run("Prepare invoice dataset " + n);
		assert.equal(run.verification, "verified");
		console.log("Session", n, "verified");
	}
	const [rule] = await distill();
	assert.equal(rule.sourceEpisodeIds.length, 2);
	const md = renderRulesMarkdown([rule]);
	assert.deepEqual(parseRulesMarkdown(md)[0], rule);
	await writeFile(here(".pi-memo/rules.md"), md);
	const check = async (content, status) => {
		await writeFile(here("seed.mjs"), content);
		const c = await inspectEvidence(rootDir, rule, scripts);
		assert.equal(c.status, status);
		const retrieve = createRuleRetriever({ rootDir, repoStack: ["node"], taskPrompt: "invoice" });
		const actual = await retrieve({ context: { systemPrompt: "Base", messages: [] } });
		assert.equal(Boolean(actual), !c.withheld);
		console.log("npm run prepareData → seed → seed.mjs |", status, "|", c.withheld ? "WITHHELD" : "REUSED");
	};
	await check(src, "matched");
	await check("// documentation only\n" + src, "format-only");
	assert.equal((await distill()).length, 1);
	await check(src.replace("ready", "obsolete"), "changed");
	assert.equal((await distill()).length, 0, "Old recoveries must not be pinned to changed code");
	const run = await createHarness({ ...config, streamFn: createMockStreamFn([reply("Check")]) }).run(
		"invoice",
	);
	assert.match(await readFile(run.sessionPath, "utf8"), /"type":"rule_check".*"withheld":true/);
	await check(src, "matched");
	const prompts = [];
	const mock = createMockStreamFn([
		call("migrate", `node -e "require('fs').writeFileSync('seed.mjs','export const legacy=true;')"`),
		reply("The generator has changed. Review the preparation rule before using it again."),
	]);
	const updated = await createHarness({
		...config,
		streamFn: (model, context, opts) => {
			prompts.push(context.systemPrompt);
			return mock(model, context, opts);
		},
	}).run("Retire the invoice data generator in seed.mjs and check the stored rule.");
	assert.equal(prompts.length, 2);
	assert.match(prompts[0], /npm run prepareData/);
	assert.doesNotMatch(prompts[1], /npm run prepareData/);
	const log = await readFile(updated.sessionPath, "utf8");
	assert.match(log, /"type":"rule_check".*"turn":2.*"withheld":true/);
	if (process.argv.includes("--record")) await writeFile("web/src/data/retired.jsonl", log);
	console.log("PASS · removed a rule between model requests after a tool changed its dependency");
	await rm(here("seed.mjs"));
	assert.equal((await inspectEvidence(rootDir, rule, scripts)).status, "missing");
	await symlink(process.execPath, here("seed.mjs"));
	assert.equal((await inspectEvidence(rootDir, rule, scripts)).status, "missing");
	await rm(here("seed.mjs"));
	await writeFile(here("seed.mjs"), "function f(){return 1}");
	await pinEvidence(rootDir, rule, scripts);
	await writeFile(here("seed.mjs"), "function f(){return\n1}");
	assert.equal((await inspectEvidence(rootDir, rule, scripts)).status, "changed");
	console.log(
		"PASS · retained provenance, rejected stale drafts, checked missing files, symlinks and significant newlines",
	);
} finally {
	await rm(rootDir, { recursive: true, force: true });
}
