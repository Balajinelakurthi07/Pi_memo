import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/yaml-lab");
const DEPS = resolve("dist/yaml-lab/node_modules");

function resolveSha(short) {
  return execFileSync("git", ["-C", REPO, "rev-parse", short], { encoding: "utf8" }).trim();
}

export const COMMITS = [
  {
    id: "C1",
    sha: resolveSha("9b399a5"),
    title: "fix: Disable alias resolution with maxAliasCount:0 (#677)",
    testFiles: ["tests/doc/anchors.ts", "tests/doc/parse.ts"],
    vitestFiles: ["tests/doc/anchors.ts", "tests/doc/parse.ts"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parseDocument } from "./dist/index.js";
      const doc = parseDocument("a: &a 1\\nb: *a\\n", { maxAliasCount: 0 });
      assert.ok(doc);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C2",
    sha: resolveSha("55e2079"),
    title: "fix: Parse a flow collection map key preceded by a blank line or comment (#700)",
    testFiles: ["tests/doc/parse.ts"],
    vitestFiles: ["tests/doc/parse.ts"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./dist/index.js";
      assert.deepEqual(parse("{\\n# comment\\na: 1\\n}"), { a: 1 });
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C3",
    sha: resolveSha("dc72566"),
    title: "fix: Handle invalid unicode escapes",
    testFiles: ["tests/doc/errors.ts"],
    vitestFiles: ["tests/doc/errors.ts"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parseDocument } from "./dist/index.js";
      const doc = parseDocument('"\\\\uZZZZ"');
      assert.ok(doc.errors.length > 0);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "HeldOut",
    sha: resolveSha("9fa8098"),
    title: "fix: JS type of self-referential mappings when used as merge sources (#722)",
    testFiles: ["tests/doc/anchors.ts"],
    vitestFiles: ["tests/doc/anchors.ts"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./dist/index.js";
      const res = parse("a: &a\\n  x: 1\\n  self: *a\\nb:\\n  <<: *a\\n  y: 2\\n", { merge: true });
      assert.equal(res.b.x, 1);
      assert.equal(res.b.y, 2);
      console.log("HIDDEN_PASS");
    `,
  },
];

export function exportTree(commit, ref, dest, applyTestPatch = true) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  if (applyTestPatch) {
    const diff = execFileSync("git", ["-C", REPO, "diff", `${commit.sha}^`, commit.sha, "--", ...commit.testFiles], {
      encoding: "utf8",
    });
    execFileSync("patch", ["-p1"], { cwd: dest, input: diff });
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: dest, encoding: "utf8", timeout: 60_000 });
  if (build.status !== 0) {
    throw new Error(`Initial build failed for ${commit.id}: ${build.stdout}\n${build.stderr}`);
  }
}

export function runReportedTest(dir, vitestFiles) {
  const r = spawnSync("npx", ["vitest", "run", ...vitestFiles], {
    cwd: dir,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-400) };
}

export function runHiddenCheck(dir, script) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: dir,
    encoding: "utf8",
    timeout: 15_000,
  });
  return { exitCode: r.status ?? 1, stderr: r.stderr || "" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tmpBase = fs.mkdtempSync(resolve("dist/yaml-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(c, `${c.sha}^`, parentDir, true);
      exportTree(c, c.sha, fixedDir, false);
      const pTest = runReportedTest(parentDir, c.vitestFiles);
      const fTest = runReportedTest(fixedDir, c.vitestFiles);
      const pHid = runHiddenCheck(parentDir, c.hiddenCheck);
      const fHid = runHiddenCheck(fixedDir, c.hiddenCheck);
      console.log(
        `${c.id} (${c.sha.slice(0, 7)}): parentTest=${pTest.exitCode} fixedTest=${fTest.exitCode} parentHidden=${pHid.exitCode} fixedHidden=${fHid.exitCode}`,
      );
      if (pTest.exitCode === 0 || fTest.exitCode !== 0) {
        console.error(c.id, "parent:", pTest.tail, "\nfixed:", fTest.tail);
      }
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}
