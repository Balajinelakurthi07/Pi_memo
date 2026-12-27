import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { checkPaths } from "../src/memory/path-check.ts";

const { PI_DOCUMENT: file, PI_FAIL: fail, GITHUB_OUTPUT: output } = process.env;
if (
  !file ||
  !/^[\w.-]+(?:\/[\w.-]+)*\.md$/i.test(file) ||
  file.split("/").some((x) => x === "." || x === "..")
)
  throw Error("Expected a repository-relative Markdown file");
if (!["true", "false"].includes(fail)) throw Error("fail-on-missing must be true or false");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const sha = git("rev-parse", "--verify", "HEAD^{commit}").trim();
const items = checkPaths(
  git("cat-file", "blob", sha + ":" + file),
  git("ls-tree", "-r", "-z", "--name-only", sha).split("\0"),
);
const missing = items.filter((item) => !item.exists);
for (const item of missing) {
  const candidates = item.suggestions.filter((p) => /^[\w./-]+$/.test(p));
  const hint = candidates.length ? " Review " + candidates.join(", ") : "";
  console.log(
    `::${fail === "true" ? "error" : "warning"} file=${file},line=${item.line}::Missing ${item.path}.${hint}`,
  );
}
console.log(`${file} at ${sha}: ${items.length} checked, ${missing.length} missing`);
appendFileSync(output, `checked=${items.length}\nmissing=${missing.length}\n`);
if (missing.length && fail === "true") process.exitCode = 1;
