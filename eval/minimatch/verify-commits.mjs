import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/minimatch-lab");
const DEPS = resolve("dist/minimatch-lab/node_modules");

function resolveSha(short) {
  return execFileSync("git", ["-C", REPO, "rev-parse", short], { encoding: "utf8" }).trim();
}

export const COMMITS = [
  {
    id: "C1",
    sha: resolveSha("7953af1"),
    title: "do not allow .. to consume drive letter on Windows",
    testFile: "test/win-drive-dotdot.js",
    testContent: `import t from 'tap'
import { Minimatch } from '../dist/esm/index.js'

const mw1 = new Minimatch('public/**', { optimizationLevel: 1, platform: 'win32' })
const mw2 = new Minimatch('public/**', { optimizationLevel: 2, platform: 'win32' })
const mu1 = new Minimatch('public/**', { optimizationLevel: 1, platform: 'darwin' })
const mu2 = new Minimatch('public/**', { optimizationLevel: 2, platform: 'darwin' })
t.equal(mw1.match('C:/../public/secret'), false)
t.equal(mw2.match('C:/../public/secret'), false)
t.equal(mu1.match('C:/../public/secret'), false)
t.equal(mu2.match('C:/../public/secret'), true)
`,
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { Minimatch } from "./dist/esm/index.js";
      const mw2 = new Minimatch("public/**", { optimizationLevel: 2, platform: "win32" });
      assert.equal(mw2.match("D:/../public/key"), false);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C2",
    sha: resolveSha("3a0d83b"),
    title: "fix partial matching of globstar patterns (#284)",
    testFile: "test/partial-globstar.js",
    testContent: `import t from 'tap'
import { minimatch } from '../dist/esm/index.js'

t.equal(minimatch('/a/b', '/**/c', { partial: true }), true)
t.equal(minimatch('/a', '/a/**/c', { partial: true }), true)
t.equal(minimatch('a/b', 'a/**/c', { partial: true }), true)
t.equal(minimatch('x/b', 'a/**/c', { partial: true }), false)
`,
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { minimatch } from "./dist/esm/index.js";
      assert.equal(minimatch("/foo/bar", "/**/baz", { partial: true }), true);
      assert.equal(minimatch("foo/bar", "baz/**/qux", { partial: true }), false);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "HeldOut",
    sha: resolveSha("2e111f3"),
    title: "coalesce consecutive non-globstar * characters (GHSA-3ppc-4f35-3m26)",
    testFile: "test/coalesce-stars.js",
    testContent: `import t from 'tap'
import { Minimatch } from '../dist/esm/index.js'

const me = 'a/*/b'
const sky = 'a/' + '*'.repeat(100) + '/b'
t.strictSame(new Minimatch(sky).set, new Minimatch(me).set)
`,
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { Minimatch } from "./dist/esm/index.js";
      const a = new Minimatch("x/*****/y");
      const b = new Minimatch("x/*/y");
      assert.deepEqual(a.set.map((r) => r.map(String)), b.set.map((r) => r.map(String)));
      console.log("HIDDEN_PASS");
    `,
  },
];

export function exportTree(commit, ref, dest) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  fs.writeFileSync(join(dest, commit.testFile), commit.testContent, "utf8");
  // Build once via tshy (matches v10 "prepare": "tshy")
  const build = spawnSync("npm", ["run", "prepare"], { cwd: dest, encoding: "utf8", timeout: 60_000 });
  if (build.status !== 0) {
    throw new Error(`Initial prepare (tshy) failed for ${commit.id}: ${build.stdout}\n${build.stderr}`);
  }
}

export function runReportedTest(dir, testFile) {
  const r = spawnSync("npx", ["tap", "--disable-coverage", testFile], {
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
  const tmpBase = fs.mkdtempSync(resolve("dist/minimatch-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(c, `${c.sha}^`, parentDir);
      exportTree(c, c.sha, fixedDir);
      const pTest = runReportedTest(parentDir, c.testFile);
      const fTest = runReportedTest(fixedDir, c.testFile);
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
