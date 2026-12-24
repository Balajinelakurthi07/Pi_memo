import { execFileSync } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { codeFingerprint, digest, inspectEvidence, referenced, type ScriptMap } from "./script-check.js";

// Compare current documentation to the command definitions at a trusted Git revision.
// Reading blobs does not run the repo's install hooks, check out code or mutate its index.
export async function auditInstructions(root: string, doc: string, ref: string) {
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: root,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 1048576,
		});
	const base = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim();
	const prefix = git("rev-parse", "--show-prefix").trim();
	const path = await realpath(resolve(root, doc));
	const rel = relative(await realpath(root), path);
	if (rel === ".." || rel.startsWith("../") || isAbsolute(rel))
		throw Error("Instructions must be in the project.");
	const scan = (text: string) => {
		let fence = "";
		const commands: { line: number; name: string; scoped: boolean }[] = [];
		for (const [i, line] of text.split(/\r?\n/).entries()) {
			const marker = line.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1];
			if (marker) {
				if (!fence) fence = marker;
				else if (marker.startsWith(fence)) fence = "";
				continue;
			}
			const snippets =
				fence || /^\s*(?:\$\s*)?npm\s+run/.test(line)
					? [line.split(/\s+#/)[0]]
					: Array.from(line.matchAll(/\x60([^\x60]+)\x60/g), (m) => m[1]);
			for (const snippet of snippets)
				for (const name of new Set(referenced(snippet)))
					commands.push({
						line: i + 1,
						name,
						scoped: /(?:^|\s)(?:-w|--workspaces?|--prefix)(?:\s|=|$)/.test(snippet),
					});
		}
		return commands;
	};
	const lines = scan(await readFile(path, "utf8"));
	let oldDocs: Set<string> | undefined;
	try {
		oldDocs = new Set(scan(git("cat-file", "blob", base + ":" + prefix + rel)).map((x) => x.name));
	} catch {
		/* Documentation may be new. */
	}
	const previous = JSON.parse(git("cat-file", "blob", base + ":" + prefix + "package.json")).scripts ?? {};
	const scripts: ScriptMap = JSON.parse(await readFile(resolve(root, "package.json"), "utf8")).scripts ?? {};
	const cached = new Map<string, { code: string; raw: string } | undefined>();
	const readBlob = async (_: string, name: string) => {
		if (cached.has(name)) return cached.get(name);
		try {
			const file = prefix + name;
			if (!/^100(644|755) blob /.test(git("ls-tree", base, "--", name))) return;
			const contents = git("cat-file", "blob", base + ":" + file);
			if (Buffer.byteLength(contents) > 524288) return;
			const result = { code: codeFingerprint(contents, name), raw: digest(contents) };
			cached.set(name, result);
			return result;
		} catch {
			return;
		}
	};
	const items = [];
	for (const { line, name, scoped } of lines) {
		const command = "npm run " + name;
		if (scoped) {
			items.push({
				line,
				command,
				documentedAtBase: oldDocs?.has(name) ?? null,
				changed: [],
				missing: [],
				cosmetic: [],
				workspace: [name],
				status: "partial",
				withheld: true,
			});
			continue;
		}
		const before = await inspectEvidence(root, { prescription: command }, previous, readBlob);
		const now = await inspectEvidence(
			root,
			{ prescription: command, scriptSnapshot: before.snapshot, fileSnapshot: before.files },
			scripts,
		);
		const added = !Object.hasOwn(previous, name) && !now.missing.length;
		const status = now.workspace.length
			? "partial"
			: added
				? "new"
				: before.withheld && !now.missing.length
					? "unknown-base"
					: now.status;
		items.push({
			line,
			command,
			documentedAtBase: oldDocs?.has(name) ?? null,
			status,
			changed: added ? [] : now.changed,
			missing: now.missing,
			cosmetic: now.cosmetic,
			workspace: now.workspace,
			withheld: !!now.workspace.length || (!added && (now.withheld || before.withheld)),
		});
	}
	return { base, items };
}
