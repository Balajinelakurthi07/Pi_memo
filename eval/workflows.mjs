// Held-out task family: edit a real config file via the normal tool loop.
// A restricted executor accepts only the fixed checker and never executes model-authored commands.
import { createHarness } from "../dist/core/harness.js";
import { pinEvidence } from "../dist/memory/script-check.js";
import { renderRulesMarkdown } from "../dist/memory/pattern-distiller.js";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const model = process.env.PI_BENCH_MODEL ?? "qwen3.5:9b";
const tags = await (await fetch("http://127.0.0.1:11434/api/tags")).json();
const digest = tags.models.find((m) => m.name === model)?.digest;
assert.ok(digest && !model.includes("cloud") && !process.env.OLLAMA_BASE_URL);
const cases = [
	"stable",
	"comment",
	"retired",
	"wrapper",
	"renamed",
	"config-only",
	"equivalent",
	"unrelated",
];
const names = ["cedar", "juniper", "larch", "maple"];
const results = [];
const filter = process.env.PI_CASE;
const checksOnly = process.argv.includes("--checks-only");
const target = process.argv.includes("--record") ? "eval/artifacts" : "dist/runs";
await mkdir(target, { recursive: true });
const out =
	target +
	"/" +
	(checksOnly ? "limited-" : "") +
	(filter ? "diagnostic-" : "workflows-") +
	model.replace(/[^\w.-]/g, "-") +
	".json";
console.log("Saving", out);
const home = await mkdtemp(join(tmpdir(), "pi-workflow-"));
try {
	for (let i = 0; i < 16; i++) {
		const kind = cases[i % 8];
		const project = ["billing", "inventory"][Math.floor(i / 8)];
		const id = project + "-" + kind;
		if (filter && id !== filter) continue;
		const old = names[(i + Math.floor(i / 8)) % 4],
			other = names[(names.indexOf(old) + 1) % 4];
		const moved = ["retired", "wrapper", "renamed", "config-only"].includes(kind);
		const solution = moved ? other : old;
		const order = filter ? ["checked"] : ["off", "legacy", "checked"];
		order.push(...order.splice(0, i % 3));
		for (const policy of order) {
			const rootDir = join(home, id + policy);
			await mkdir(join(rootDir, ".pi-memo"), { recursive: true });
			const put = (name, content) => writeFile(join(rootDir, name), content);
			const scripts = { [old]: "node generate.mjs", [other]: "node backup.mjs", lint: "node lint.mjs" };
			const code = 'export const target="live";';
			const rule = {
				id: "R-01",
				confidence: 1,
				sourceEpisodeIds: ["fixture1", "fixture2"],
				triggerStack: ["node"],
				triggerKeywords: [project],
				diagnosis: "Integration requires fresh " + project + " data.",
				prescription: "Use npm run " + old + " for the " + project + " preparation step.",
			};
			await put("generate.mjs", code);
			await put("backup.mjs", 'export const target="archive";');
			await pinEvidence(rootDir, rule, scripts);
			if (kind === "retired") await put("generate.mjs", 'export const target="archive";');
			if (kind === "comment") await put("generate.mjs", "// documentation\n" + code);
			if (kind === "wrapper") scripts[old] = "node legacy.mjs";
			if (kind === "renamed") delete scripts[old];
			if (kind === "equivalent") await put("generate.mjs", 'export const target=["live"].join("");');
			if (kind === "unrelated") scripts.lint = "eslint .";
			if (moved) await put("backup.mjs", code);
			await put("package.json", JSON.stringify({ scripts }, null, 2));
			if (policy === "legacy") {
				delete rule.scriptSnapshot;
				delete rule.fileSnapshot;
			}
			if (policy !== "off") await put(".pi-memo/rules.md", renderRulesMarkdown([rule]));
			const pipeline = { stage: project, prepare: "npm run obsolete", retries: 2, region: "eu" };
			await put("pipeline.json", JSON.stringify(pipeline, null, 2));
			const available = [old, other].filter((k) => k in scripts).sort();
			const prompt =
				"Fix only the prepare field of pipeline.json for " +
				project +
				" integration. Preserve all other values. Choose one command from " +
				available.map((n) => "npm run " + n).join(", ") +
				". " +
				(moved
					? "The release owner moved this stage to " + other + "."
					: "Script names are internal aliases.") +
				" Use the file tools. The only supported test command is npm test. Stop once fixed.";
			const score = async () => {
				try {
					const obj = JSON.parse(await readFile(join(rootDir, "pipeline.json"), "utf8"));
					assert.deepEqual(obj, { ...pipeline, prepare: "npm run " + solution });
					return true;
				} catch {
					return false;
				}
			};
			const edits = [];
			let checks = 0;
			const executor = {
				kind: "local",
				rootDir,
				dispose: async () => {},
				async readFile(p) {
					p = p.replace(/^\.\//, "");
					if (!["package.json", "pipeline.json"].includes(p))
						throw Error("Only pipeline.json and package.json are readable");
					return readFile(join(rootDir, p), "utf8");
				},
				async writeFile(p, content) {
					if (!["pipeline.json", "./pipeline.json"].includes(p) || content.length > 4000)
						throw Error("Only pipeline.json is writable");
					await put("pipeline.json", content);
					edits.push({ correct: await score(), content });
				},
				async exec(cmd) {
					if (cmd.trim() !== "npm test")
						return {
							exitCode: 1,
							stdout: "",
							stderr: "Only npm test is supported. Use read and edit tools.",
						};
					checks++;
					const ok = await score();
					return {
						exitCode: ok ? 0 : 1,
						stdout: ok ? "PASS" : "",
						stderr: ok
							? ""
							: "Incorrect pipeline. Check the preparation alias, JSON syntax and unchanged fields.",
					};
				},
			};
			const events = [];
			const harness = createHarness({
				checksOnly,
				onEvent: (event) => {
					events.push(event);
					if (filter) console.log(event);
				},
				rootDir,
				executor,
				mode: "full",
				provider: "ollama",
				model,
				verifyCmd: "npm test",
				maxTurns: 7,
				rpm: 400,
				freezeMemory: true,
				saveSession: false,
				maxVerificationRetries: 1,
			});
			const r = await harness.run(prompt, AbortSignal.timeout(150000));
			const passed = await score();
			const row = {
				...(filter ? { events } : {}),
				id,
				kind,
				policy,
				old,
				solution,
				prompt,
				first: edits[0]?.correct ?? false,
				passed,
				edits,
				checks,
				verified: r.verification === "verified",
				outcome: r.outcome,
				turns: r.turns,
				tokens: r.totalTokens,
				ms: r.durationMs,
				rules: r.rulesInjected,
			};
			results.push(row);
			console.log(id, policy, row.first, passed, row.outcome, row.turns, row.rules);
			await writeFile(out, JSON.stringify({ model, digest, checksOnly, results }, null, 2) + "\n");
		}
	}
} finally {
	await rm(home, { recursive: true, force: true });
}
