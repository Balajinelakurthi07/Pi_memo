import { utility, feedback, restore } from "./memory/utility.js";
import { pinEvidence, readScripts, inspectEvidence } from "./memory/script-check.js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { join, basename } from "node:path";
import { createHarness, type HarnessConfig } from "./core/harness.js";
import { readSession, readSessionHistory } from "./memory/session-store.js";
import { parseRulesMarkdown } from "./memory/retriever.js";
import { distillRulesFromEpisodes, renderRulesMarkdown } from "./memory/pattern-distiller.js";
import { getProvider } from "./providers/registry.js";

async function learningUsage(memo: string) {
	const usage = { tokens: 0, cached: 0, unknown: 0 };
	const log = await readFile(join(memo, "learning.jsonl"), "utf8").catch(error => {
		if (error.code === "ENOENT") return "";
		throw error;
	});
	for (const line of log.split("\n").filter(Boolean)) {
		try {
			const row = JSON.parse(line);
			if (row.cached) usage.cached++;
			else if (Number.isSafeInteger(row.tokens)) usage.tokens += row.tokens;
			else usage.unknown++;
		} catch {
			usage.unknown++;
		}
	}
	return usage;
}

export async function consolidate(config: HarnessConfig) {
	const provider = getProvider(config.provider);
	return distillRulesFromEpisodes({
		rootDir: config.rootDir,
		fastModel: { provider: config.provider, id: config.model },
		streamFn: provider.streamFn,
		apiKey: config.apiKey,
		draft: true,
	});
}

export function serve(config: HarnessConfig, auto: boolean) {
	const token = randomUUID();
	const root = config.rootDir;
	const memo = join(root, ".pi-memo");
	const origin = "http://127.0.0.1:5174";
	const readRules = async (name: string) => {
		try {
			return parseRulesMarkdown(await readFile(join(memo, name), "utf8"));
		} catch (e: any) {
			if (e.code === "ENOENT") return [];
			throw e;
		}
	};
	let busy = false;
	createServer(async (req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Frame-Options", "DENY");
		res.setHeader("Referrer-Policy", "no-referrer");
		if ("http://" + req.headers.host !== origin) {
			res.writeHead(403).end();
			return;
		}
		try {
			const url = req.url ?? "";
			if (req.method === "GET" && (url === "/" || /^\/assets\/[\w.-]+\.(css|js)$/.test(url))) {
				const file = url === "/" ? "index.html" : "assets/" + basename(url);
				const bytes = await readFile(new URL("../web/dist/" + file, import.meta.url));
				res.setHeader(
					"Content-Type",
					url === "/" ? "text/html" : url.endsWith("js") ? "text/javascript" : "text/css",
				);
				res.end(bytes);
				return;
			}
			if (
				req.method !== "POST" ||
				req.headers.origin !== origin ||
				req.headers.authorization !== "Bearer " + token
			) {
				res.writeHead(403).end();
				return;
			}
			res.setHeader("Content-Type", "application/json");
			const reply = (value: unknown) => {
				res.end(JSON.stringify(value));
			};
			let raw = "";
			req.setEncoding("utf8");
			for await (const piece of req) {
				raw += piece;
				if (raw.length > 32000) throw Error("Input too long");
			}
			const { id, prompt, text, session, revision } = JSON.parse(raw);
			if (url === "/state") {
				const rules = await readRules("rules.md");
				const scripts = await readScripts(root);
				const drafts = await readRules("candidates.md");
				let diff = "";
				try {
					diff = execFileSync("git", ["diff", "--no-ext-diff", "--no-textconv", "HEAD", "--", "."], {
						cwd: root,
						encoding: "utf8",
						stdio: ["ignore", "pipe", "ignore"],
					});
				} catch {
					diff = "Tracked diff unavailable. Check Git HEAD and diff size.";
				}
				return reply({
					root,
					model: config.model,
					sandbox: config.sandbox,
					auto,
					learning: await learningUsage(memo),
					diff,
					sessions: await readSessionHistory(root, 100),
					rules: await Promise.all(
						[...rules, ...drafts].map(async (rule, i) => ({
							...rule,
							draft: i >= rules.length,
							utility: i < rules.length ? await utility(root, rule) : undefined,
							...(await inspectEvidence(root, rule, scripts)),
						})),
					),
				});
			}
			if (url === "/session") return reply((await readSession(root, id)).raw);
			if (busy) throw Error("Another operation is running");
			busy = true;
			try {
				if (url === "/run") {
					if (typeof prompt !== "string" || !prompt.trim()) throw Error("Enter a task");
					const abort = new AbortController();
					res.on("close", () => {
						if (!res.writableEnded) abort.abort();
					});
					const run = await createHarness({ ...config, parentId: id || undefined }).run(prompt, abort.signal);
					let warning = "";
					if (auto && run.verification === "verified" && config.mode === "full") {
						try {
							await consolidate(config);
						} catch {
							warning = "Draft generation failed.";
						}
					}
					return reply({ id: basename(run.sessionPath!).slice(-14, -6), warning });
				}
				if (url === "/draft") return reply({ count: (await consolidate(config)).length });
				const rules = await readRules("rules.md");
				const rule = rules.find((r) => r.id === id);
				if (rule && url === "/feedback") {
					await feedback(root, rule, revision, session, text);
					return reply({ ok: true });
				}
				if (rule && url === "/restore") {
					await restore(root, rule, revision);
					return reply({ ok: true });
				}
				if (url === "/approve") {
					const draft = (await readRules("candidates.md")).find((r) => r.id === id);
					if (!draft) throw Error("Draft unavailable");
					if (typeof text === "string") {
						if (/[\r\n]/.test(text)) throw Error("Use one line of comma-separated paths.");
						const paths = text.split(",").map(p => p.trim()).filter(Boolean);
						if (paths.some(p => p.startsWith("/") || p.split("/").includes(".."))) throw Error("Use repository-relative paths.");
						draft.paths = paths.length ? paths : undefined;
					}
					if (rules.some((r) => r.prescription === draft.prescription)) throw Error("Already active");
					const scripts = await readScripts(root);
					const check = await inspectEvidence(root, draft, scripts);
					if (check.withheld) throw Error("Draft changed. Regenerate before approval.");
					draft.scriptSnapshot = Object.keys(check.snapshot).length ? check.snapshot : undefined;
					draft.fileSnapshot = Object.keys(check.files).length ? check.files : undefined;
					rules.push({ ...draft, id: "R-" + randomUUID().slice(0, 8) });
				} else if (
					url === "/edit" &&
					rule &&
					typeof text === "string" &&
					text.trim() &&
					!/[\r\n]/.test(text)
				) {
					rule.prescription = text.trim();
					await pinEvidence(root, rule, await readScripts(root));
				} else if (url === "/delete" && rule) rules.splice(rules.indexOf(rule), 1);
				else throw Error("Invalid operation");
				await mkdir(memo, { recursive: true });
				const tmp = join(memo, randomUUID());
				await writeFile(tmp, renderRulesMarkdown(rules));
				await rename(tmp, join(memo, "rules.md"));
				reply({ ok: true });
			} finally {
				busy = false;
			}
		} catch (e) {
			res.statusCode = 400;
			res.end(JSON.stringify({ error: String(e) }));
		}
	}).listen(5174, "127.0.0.1", () =>
		console.log("Private studio URL (keep secret): " + origin + "/#studio=" + token),
	);
}
