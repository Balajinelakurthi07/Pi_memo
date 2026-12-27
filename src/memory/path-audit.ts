import { execFileSync } from "node:child_process";
import { checkPaths } from "./path-check.js";
export { checkPaths };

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
