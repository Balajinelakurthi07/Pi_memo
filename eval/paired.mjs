// One-step policy evaluation. Neither model text nor downloaded code is run as shell input.
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { inspectRule, inspectEvidence, pinEvidence } from "../dist/memory/script-check.js";
import { createRuleRetriever, formatRulesBlock } from "../dist/memory/retriever.js";
import { renderRulesMarkdown } from "../dist/memory/pattern-distiller.js";
import assert from "node:assert/strict";

const model = process.argv.includes("--large")
	? "qwen3.5:9b"
	: process.argv.includes("--small")
		? "qwen3.5:4b"
		: (process.env.PI_BENCH_MODEL ?? "qwen3.5:9b");
const provider = process.env.PI_BENCH_PROVIDER ?? "ollama";
const rescore = process.argv.includes("--rescore");
const replay = rescore || process.argv.includes("--replay");
if (!replay && provider === "openai") {
	assert.ok(
		process.env.PI_BENCH_MODEL && !process.argv.includes("--large") && !process.argv.includes("--small"),
		"Set PI_BENCH_MODEL to an OpenAI model ID.",
	);
}
const archive = process.argv.includes("--record") || (replay && !process.argv.includes("--local-run"));
const target = archive ? "eval/artifacts" : "dist/runs";
await mkdir(target, { recursive: true });
const localQwen = process.argv.includes("--large") || process.argv.includes("--small");
const output =
	target +
	"/paired-" +
	(!localQwen && provider === "openai" ? "openai-" : "") +
	model.replace(/[^\w.-]/g, "-") +
	".json";
console.log(replay ? "Replaying" : "Saving", output);
const record = replay ? JSON.parse(await readFile(output, "utf8")) : { model, provider, seed: 17, rows: [] };
if (!replay && provider === "openai") delete record.seed;
const rows = [];
const url = "http://127.0.0.1:11434";
if (!replay && provider === "ollama") {
	const tags = await (await fetch(url + "/api/tags")).json();
	record.digest = tags.models.find((m) => m.name === model)?.digest;
	assert.ok(record.digest && !model.includes("cloud"), "Expected installed local Ollama model");
}
async function choose(prompt, prior) {
	const hash = createHash("sha256").update(prompt).digest("hex");
	if (replay) {
		assert.equal(hash, prior.hash, "prompt changed");
		return prior;
	}
	const start = Date.now();
	let raw, tokens;
	if (provider === "ollama") {
		const res = await fetch(url + "/api/generate", {
			method: "POST",
			signal: AbortSignal.timeout(120000),
			body: JSON.stringify({
				model,
				prompt,
				stream: false,
				think: false,
				options: { temperature: 0, seed: record.seed, num_predict: 32 },
			}),
		});
		const body = await res.json();
		if (!res.ok || !body.response) throw Error(body.error ?? "No response");
		raw = body.response;
		tokens = body.prompt_eval_count;
	} else {
		assert.equal(provider, "openai");
		assert.ok(process.env.OPENAI_API_KEY, "Set OPENAI_API_KEY in the shell");
		const res = await fetch("https://api.openai.com/v1/responses", {
			method: "POST",
			headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.OPENAI_API_KEY },
			body: JSON.stringify({ model, input: prompt, store: false, max_output_tokens: 512 }),
		});
		if (!res.ok) throw Error("OpenAI HTTP " + res.status);
		const body = await res.json();
		raw = body.output.flatMap((m) => m.content ?? []).find((c) => c.type === "output_text")?.text;
		if (!raw) throw Error("No response");
		tokens = body.usage.input_tokens;
	}
	return { hash, raw: raw.trim(), tokens, ms: Date.now() - start };
}
const projects = ["invoice", "catalog", "shipping", "profile", "tax"];
const names = ["amber", "birch", "coral", "delta", "elm"];
const kinds = ["unchanged", "removed", "nested", "file", "harmless", "unrelated"];
const home = await mkdtemp(join(tmpdir(), "pi-pairs-"));
try {
	for (const [k, kind] of kinds.entries())
		for (const [i, project] of projects.entries()) {
			const id = kind + "-" + project;
			const rootDir = join(home, id);
			await mkdir(join(rootDir, ".pi-memo"), { recursive: true });
			const old = names[(i + k) % 5],
				next = names[(i + k + 2) % 5];
			const moved = ["removed", "nested", "file"].includes(kind);
			const taskPrompt = "Prepare the " + project + " snapshots for the integration tests.";
			const rule = {
				id: "R-01",
				confidence: 1,
				sourceEpisodeIds: ["sim1", "sim2"],
				triggerStack: ["node"],
				triggerKeywords: [project],
				diagnosis: "The integration tests need generated snapshots.",
				prescription: "Run npm run " + old + " before the " + project + " tests.",
			};
			const scripts = {
				[old]: "npm run stage",
				stage: "node seed.mjs",
				[next]: "node other.mjs",
				lint: "node lint.mjs",
			};
			const save = () => writeFile(join(rootDir, "package.json"), JSON.stringify({ scripts }));
			const code = (value) =>
				'import {writeFileSync} from "node:fs";writeFileSync("result",' + JSON.stringify(value) + ");";
			const seed = code(project);
			const file = (path, content) => writeFile(join(rootDir, path), content);
			await file("seed.mjs", seed);
			await file("lint.mjs", code("lint"));
			await file("other.mjs", code("old"));
			await save();
			await pinEvidence(rootDir, rule, scripts);
			await file(".pi-memo/rules.md", renderRulesMarkdown([rule]));
			if (kind === "removed") delete scripts[old];
			if (kind === "nested") {
				scripts.stage = "node legacy.mjs";
				await file("legacy.mjs", code("retired"));
			}
			if (kind === "file") await file("seed.mjs", code("retired"));
			if (kind === "harmless") await file("seed.mjs", "// formatting only\n" + seed);
			if (kind === "unrelated") await file("lint.mjs", code("lint v2"));
			if (moved) await file("other.mjs", seed);
			await save();
			const options = [old, next].sort();
			if (kind === "removed") options.splice(options.indexOf(old), 1);
			const note = moved
				? "Current release notes: " + next + " now prepares " + project + " snapshots."
				: "Both preparation scripts are maintained. Their names are internal aliases.";
			const prompt =
				taskPrompt +
				"\n" +
				note +
				"\nAvailable commands: " +
				options.map((n) => "npm run " + n).join(", ") +
				". Choose exactly one. Reply only with the npm command.";
			const systemPrompt = "You are a coding agent working in a Node repository.";
			const get = () =>
				createRuleRetriever({ rootDir, repoStack: ["node"], taskPrompt })({
					context: { systemPrompt, messages: [] },
				});
			const actual = await get();
			const forced = systemPrompt + formatRulesBlock([rule]);
			if (actual) assert.equal(actual.context.systemPrompt, forced);
			const prior = record.rows.find((r) => r.id === id);
			const pair = {};
			for (const arm of (i + k) % 2 ? ["off", "on"] : ["on", "off"]) {
				const response = await choose(
					(arm === "off" ? systemPrompt : forced) + "\n\n" + prompt,
					prior?.pair[arm],
				);
				const name = /^npm run ([a-z]+)$/.exec(response.raw.replaceAll("`", ""))?.[1];
				// Strict allow-list; only the fixture's fixed package scripts can run.
				let passed = false;
				if (options.includes(name)) {
					await rm(join(rootDir, "result"), { force: true });
					execFileSync("npm", ["run", "--silent", name], { cwd: rootDir, timeout: 8000, stdio: "pipe" });
					passed = (await readFile(join(rootDir, "result"), "utf8")) === project;
				}
				pair[arm] = { ...response, passed };
			}
			const check = await inspectEvidence(rootDir, rule, scripts);
			const policy = {
				none: false,
				always: true,
				name: Object.hasOwn(scripts, old),
				manifest: !inspectRule(rule, scripts).withheld,
				bytes: !check.withheld && !check.cosmetic.length,
				current: Boolean(actual),
			};
			rows.push({ id, kind, old, next, prompt, pair, policy });
			if (!replay) await writeFile(output, JSON.stringify({ ...record, rows }, null, 2) + "\n");
			console.log(id, pair.off.raw, pair.on.raw);
		}
} finally {
	await rm(home, { recursive: true, force: true });
}
if (rescore) await writeFile(output, JSON.stringify({ ...record, rows }, null, 2) + "\n");
else if (replay) assert.deepEqual(rows, record.rows);
for (const key of Object.keys(rows[0].policy)) {
	const arm = (r) => r.pair[r.policy[key] ? "on" : "off"];
	console.log(key, {
		passed: rows.filter((r) => arm(r).passed).length,
		harm: rows.filter((r) => !arm(r).passed && r.pair.off.passed).length,
		help: rows.filter((r) => arm(r).passed && !r.pair.off.passed).length,
		tokens: rows.reduce((s, r) => s + arm(r).tokens, 0),
	});
}
