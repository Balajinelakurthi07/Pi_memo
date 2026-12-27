// Build a standalone npm-installable Git tag. Push the tag explicitly after testing.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const dir = mkdtempSync(join(tmpdir(), "pi-memo-agent-"));
const run = (exe, args, opts = {}) => execFileSync(exe, args, { encoding: "utf8", ...opts }).trim();
try {
  const archive = run("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: "adapters/agent" })
    .split("\n")
    .at(-1);
  run("tar", ["-xzf", join(dir, archive), "-C", dir]);
  const root = join(dir, "package");
  const pkg = JSON.parse(readFileSync(join(root, "package.json")));
  delete pkg.scripts;
  delete pkg.devDependencies;
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  const index = join(dir, "index");
  const git = (...args) =>
    run("git", args, {
      cwd: root,
      env: { ...process.env, GIT_INDEX_FILE: index, GIT_DIR: gitDir, GIT_WORK_TREE: root },
    });
  const gitDir = run("git", ["rev-parse", "--absolute-git-dir"]);
  git("add", "-f", "--", ".");
  const tag = "agent-v" + pkg.version;
  const commit = git("commit-tree", git("write-tree"), "-m", "Pack Pi-Memo Agent " + pkg.version);
  git("tag", tag, commit);
  console.log(tag, commit);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
