// Recompute scores from saved edits. Does not contact an inference server.
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
const read = async (file) => JSON.parse(await readFile("eval/artifacts/" + file + ".json", "utf8"));
const policies = ["off", "legacy", "checked"];
const reports = [];
let baseline;
for (const checksOnly of [false, true]) {
	const raw = await read((checksOnly ? "limited-" : "") + "workflows-qwen3.5-9b");
	const { results, model, digest } = raw;
	assert.equal(results.length, 48);
	assert.equal(!!raw.checksOnly, checksOnly);
	const off = results.filter((r) => r.policy === "off");
	assert.equal(new Set(off.map((r) => r.id)).size, 16);
	const lookup = new Map(results.map((r) => [r.id + "-" + r.policy, r]));
	assert.equal(lookup.size, 48);
	const specs = off.map(({ id, prompt, solution }) => ({ id, prompt, solution }));
	if (!baseline) baseline = { specs, model, digest };
	else assert.deepEqual({ specs, model, digest }, baseline);
	for (const row of results) {
		const control = lookup.get(row.id + "-off");
		assert.equal(row.prompt, control.prompt);
		assert.equal(row.solution, control.solution);
		if (row.policy === "off") assert.equal(row.rules, 0);
		for (const edit of row.edits) {
			let obj;
			try {
				obj = JSON.parse(edit.content);
			} catch {}
			assert.equal(
				edit.correct,
				isDeepStrictEqual(obj, {
					stage: row.id.split("-")[0],
					prepare: "npm run " + row.solution,
					retries: 2,
					region: "eu",
				}),
			);
		}
		assert.equal(row.first, row.edits[0]?.correct ?? false);
		assert.equal(row.passed, row.edits.at(-1)?.correct ?? false);
		if (row.verified) assert.ok(row.passed);
	}
	const stats = policies.map((policy) => {
		const rows = off.map((r) => lookup.get(r.id + "-" + policy));
		const changes = (key, val) =>
			rows.filter((r, i) => off[i][key] !== val && r[key] === val).map((r) => r.id);
		const count = (key) => rows.filter((r) => r[key]).length;
		return {
			policy,
			first: count("first"),
			passed: count("passed"),
			verified: count("verified"),
			injected: count("rules"),
			tokens: rows.reduce((sum, r) => sum + r.tokens, 0),
			firstHelp: changes("first", true),
			firstHarm: changes("first", false),
			help: changes("passed", true),
			harm: changes("passed", false),
		};
	});
	const cases = off.map((r) => ({
		id: r.id,
		prompt: r.prompt,
		solution: r.solution,
		results: policies.map((p) => {
			const { edits, verified, outcome, rules, first, passed, turns } = lookup.get(r.id + "-" + p);
			return {
				edits: edits.map((e) => {
					try {
						return String(JSON.parse(e.content).prepare);
					} catch {
						return "Invalid JSON";
					}
				}),
				verified,
				outcome,
				rules,
				first,
				passed,
				turns,
			};
		}),
	}));
	reports.push({ model, checksOnly, stats, cases });
	console.log(model, checksOnly ? "check" : "bash", JSON.stringify(stats));
}
const json = JSON.stringify(reports, null, 2) + "\n";
const path = "web/src/data/workflow-summary.json";
if (process.argv.includes("--sync")) await writeFile(path, json);
else assert.equal(await readFile(path, "utf8"), json, "Workflow results changed. Inspect, then use --sync.");
for (const file of [
	"test-evidence",
	"path-study",
	"paired-qwen3.5-4b",
	"paired-qwen3.5-9b",
	"instruction-audit",
	"retention",
	"script-history",
]) {
	const path = "web/src/data/" + file + ".json";
	const data = await read(file);
	if (process.argv.includes("--sync")) await writeFile(path, JSON.stringify(data, null, 2) + "\n");
	else assert.deepEqual(JSON.parse(await readFile(path, "utf8")), data);
}
