import { execFileSync } from "node:child_process";
import { posix } from "node:path";

// Check literal, root-relative references in code spans against one immutable Git tree.
// Restrict the grammar so URLs, glob expressions and examples with variables are skipped.
export function checkPaths(markdown: string, paths: string[]) {
	const tree = new Set<string>();
	for (const file of paths) {
		if (!file) continue;
		tree.add(file);
		for (
			let dir = posix.dirname(file);
			dir !== "." && dir !== "/" && !tree.has(dir);
			dir = posix.dirname(dir)
		)
			tree.add(dir);
	}
	const byName = new Map<string, string[]>();
	for (const key of tree) {
		const name = posix.basename(key);
		if (!byName.has(name)) byName.set(name, []);
		byName.get(name)!.push(key);
	}
	function candidates(path: string) {
		const parts = path.split("/");
		const base = parts.at(-1)!;
		const options = new Set(byName.get(base) ?? []);
		// Also consider an old filename whose leading qualifier was dropped.
		const leaf = base.split("_").at(-1)!;
		if (leaf.includes(".") && leaf !== base && tree.has(posix.join(posix.dirname(path), leaf)))
			options.add(posix.join(posix.dirname(path), leaf));
		const score = (p: string) => {
			const other = p.split("/");
			let i = 0,
				j = 0;
			while (i < other.length && parts[i] === other[i]) i++;
			while (j < other.length && parts.at(-j - 1) === other.at(-j - 1)) j++;
			return 2 * i + j;
		};
		return [...options].sort((a, b) => score(b) - score(a) || a.localeCompare(b)).slice(0, 3);
	}
	const items = [];
	let fence = "";
	for (const [n, line] of markdown.split(/\r?\n/).entries()) {
		const marker = line.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1];
		if (marker) {
			if (!fence) fence = marker;
			else if (marker.startsWith(fence)) fence = "";
			continue;
		}
		const snippets = fence ? [line] : Array.from(line.matchAll(/\x60([^\x60]+)\x60/g), (m) => m[1]);
		const tokens = new Set(
			snippets
				.flatMap((s) => s.split(/\s+/))
				.map((s) => s.replace(/^\.\//, "").replace(/\/$/, "").split("::")[0]),
		);
		for (const path of tokens) {
			if (
				!/^[\w.-]+(?:\/[\w.-]+)+$/.test(path) ||
				path.startsWith("-") ||
				path.split("/").some((p) => p === "." || p === "..")
			)
				continue;
			if (!tree.has(path.split("/")[0]) || path.split("/").includes("...")) continue;
			const exists = tree.has(path);
			items.push({ line: n + 1, path, exists, suggestions: exists ? [] : candidates(path) });
		}
	}
	return items;
}

export function auditPaths(root: string, doc: string, revision = "HEAD") {
	if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(doc) || doc.split("/").includes(".."))
		throw Error("Use a repository-relative document path");
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: root,
			encoding: "utf8",
			maxBuffer: 32 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"],
		});
	const base = git("rev-parse", "--verify", "--end-of-options", revision + "^{commit}").trim();
	const prefix = git("rev-parse", "--show-prefix").trim();
	const markdown = git("cat-file", "blob", base + ":" + prefix + doc);
	const paths = git("ls-tree", "-r", "-z", "--name-only", base, "--", ".").split("\0");
	const items = checkPaths(markdown, paths);
	return { base, doc, items };
}
