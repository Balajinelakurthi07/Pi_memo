import { createHash } from "node:crypto";
import { parse } from "acorn";
import { readFile, realpath, stat } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import type { RecoveryEvidence, DistilledRule } from "./types.js";

export type ScriptMap = Record<string, string>;
export async function readScripts(root: string): Promise<ScriptMap> {
	try {
		const data = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
		return data?.scripts && typeof data.scripts === "object" ? data.scripts : {};
	} catch {
		return {};
	}
}

// Track literal npm run dependencies and npm's implicit pre/post hooks. Never evaluate shell text.
export function referenced(text: string) {
	return Array.from(text.matchAll(/\bnpm\s+run(?:-script)?\s+["']?([\w:@./-]+)/g), (m) =>
		m[1].replace(/\.$/, ""),
	).filter((n) => !n.startsWith("-"));
}
export function inspectRule(rule: RecoveryEvidence, scripts: ScriptMap) {
	const visited = new Set<string>();
	const seen = new Map<string, string>();
	const missing = new Set<string>();
	const workspace = new Set<string>();
	const dependencies = (text: string) =>
		text.split(/[;&|\n]+/).flatMap((chunk) => {
			const names = referenced(chunk);
			if (/(?:^|\s)(?:-w|--workspaces?|--prefix)(?:\s|=|$)/.test(chunk)) {
				names.forEach((name) => workspace.add(name));
				return [];
			}
			return names;
		});
	const pending = dependencies(rule.prescription);
	while (pending.length) {
		const name = pending.pop()!;
		if (!Object.hasOwn(scripts, name) || typeof scripts[name] !== "string") {
			missing.add(name);
			continue;
		}
		if (visited.has(name)) continue;
		visited.add(name);
		for (const key of [name, "pre" + name, "post" + name]) {
			if (!Object.hasOwn(scripts, key) || typeof scripts[key] !== "string") continue;
			const command = scripts[key];
			seen.set(key, createHash("sha256").update(command).digest("hex"));
			pending.push(...dependencies(command));
		}
	}
	const snapshot = Object.fromEntries(seen);
	const before = rule.scriptSnapshot;
	const changed = before
		? [...new Set([...Object.keys(before), ...seen.keys()])].filter(
				(k) => before[k] !== snapshot[k] && !missing.has(k),
			)
		: [];
	const status = missing.size
		? "missing"
		: changed.length
			? "changed"
			: !seen.size
				? "unscoped"
				: before
					? "matched"
					: "untracked";
	return {
		status,
		workspace: [...workspace],
		missing: [...missing],
		changed,
		snapshot,
		withheld: missing.size > 0 || changed.length > 0,
	};
}
export function pinRule(rule: DistilledRule, scripts: ScriptMap) {
	const check = inspectRule(rule, scripts);
	if (check.missing.length) throw Error("Missing npm scripts: " + check.missing.join(", "));
	rule.scriptSnapshot = Object.keys(check.snapshot).length ? check.snapshot : undefined;
}

export const digest = (s: string) => createHash("sha256").update(s).digest("hex");

// Preserve significant AST structure (including automatic semicolon insertion).
// Acorn exposes source offsets and raw literals. Only offsets are omitted.
export function codeFingerprint(source: string, path: string) {
	try {
		const tree = parse(source, {
			ecmaVersion: "latest",
			sourceType: path.endsWith(".cjs") ? "script" : "module",
			allowHashBang: true,
		});
		const text = JSON.stringify(tree, (key, value) => {
			if (key === "start" || key === "end") return undefined;
			if (typeof value === "bigint") return String(value);
			return value;
		});
		return "ast1-" + digest(text);
	} catch {
		return "raw1-" + digest(source);
	}
}
export async function scriptFile(root: string, path: string) {
	try {
		const base = await realpath(root);
		const target = await realpath(join(base, path));
		const rel = relative(base, target);
		if (isAbsolute(rel) || rel === ".." || rel.startsWith("../")) return;
		const meta = await stat(target);
		if (!meta.isFile() || meta.size > 524288) return;
		const source = await readFile(target, "utf8");
		return { code: codeFingerprint(source, path), raw: digest(source) };
	} catch {
		return;
	}
}

// Only literal test targets are checked. Names of pytest options and selectors
// are not interpreted as filesystem paths.
export function pytestPaths(text: string) {
	const paths = new Set<string>();
	for (const match of text.matchAll(/\bpytest\s+([^;&|\n`]+)/g)) {
		for (const word of match[1].split(/\s+/)) {
			const path = word
				.split("::")[0]
				.replace(/^['"]?(?:\.\/)?/, "")
				.replace(/['".,]+$/, "")
				.replace(/\/$/, "");
			if (/^(?:tests?|testing)\/[\w.\/-]+$/.test(path) && !path.split("/").includes("..")) paths.add(path);
		}
	}
	return [...paths];
}
export async function inspectEvidence(
	root: string,
	rule: RecoveryEvidence,
	scripts: ScriptMap,
	readEntry = scriptFile,
) {
	const base = inspectRule(rule, scripts);
	const paths = new Set<string>();
	for (const name of Object.keys(base.snapshot)) {
		for (const m of scripts[name].matchAll(
			/(?:^|[;&|]\s*)node\s+["']?(?:\.\/)?([\w.-]+(?:\/[\w.-]+)*\.[cm]?js)(?=["'\s;&|]|$)/g,
		)) {
			if (!m[1].split("/").includes("..")) paths.add(m[1]);
		}
	}
	const files: NonNullable<DistilledRule["fileSnapshot"]> = {};
	const missing = [...base.missing],
		changed = [...base.changed],
		cosmetic: string[] = [];
	const tests = pytestPaths(rule.prescription);
	for (const target of tests) {
		try {
			const base = await realpath(root);
			const rel = relative(base, await realpath(join(base, target)));
			if (isAbsolute(rel) || rel === ".." || rel.startsWith("../")) missing.push(target);
		} catch {
			missing.push(target);
		}
	}
	for (const path of paths) {
		const current = await readEntry(root, path);
		if (!current) {
			missing.push(path);
			continue;
		}
		files[path] = current;
		const saved = rule.fileSnapshot?.[path];
		if (saved && saved.code !== current.code) changed.push(path);
		else if (saved && saved.raw !== current.raw) cosmetic.push(path);
	}
	if (rule.fileSnapshot) {
		for (const path of Object.keys(rule.fileSnapshot)) if (!paths.has(path)) changed.push(path);
		for (const path of paths) if (!Object.hasOwn(rule.fileSnapshot, path)) changed.push(path);
	}
	const status = missing.length
		? "missing"
		: changed.length
			? "changed"
			: base.workspace.length
				? "partial"
				: cosmetic.length
					? "format-only"
					: paths.size && !rule.fileSnapshot
						? "untracked"
						: tests.length && base.status === "unscoped"
							? "path-exists"
							: base.status;
	return {
		...base,
		files,
		missing,
		changed,
		cosmetic,
		status,
		withheld: !!(missing.length || changed.length || base.workspace.length),
	};
}

export async function pinEvidence(root: string, rule: DistilledRule, scripts: ScriptMap) {
	const evidence = await inspectEvidence(root, rule, scripts);
	if (evidence.workspace.length) throw Error("Workspace commands require manual review");
	if (evidence.missing.length) throw Error("Unavailable dependencies: " + evidence.missing.join(", "));
	pinRule(rule, scripts);
	rule.fileSnapshot = Object.keys(evidence.files).length ? evidence.files : undefined;
}
