import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/acorn-lab");
const DEPS = resolve("dist/acorn-lab/node_modules");

function resolveSha(short) {
  return execFileSync("git", ["-C", REPO, "rev-parse", short], { encoding: "utf8" }).trim();
}

export const COMMITS = [
  {
    id: "C1",
    sha: resolveSha("cbaef00"),
    title: "Treat ?. like . in token context tracking (division after ?.return / ?.of)",
    testFiles: ["test/tests-optional-chaining.js"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./acorn/dist/acorn.mjs";
      const ast = parse("a?.return / 2", { ecmaVersion: 2022 });
      assert.equal(ast.body[0].expression.type, "BinaryExpression");
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C2",
    sha: resolveSha("700ed60"),
    title: "Force tokenizer state to non-expression context after an identifier (slash after variable named of)",
    testFiles: ["test/tests-harmony.js"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./acorn/dist/acorn.mjs";
      const ast = parse("function f(){ of\\n/ 2 }", { ecmaVersion: 2022 });
      assert.ok(ast);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C3",
    sha: resolveSha("2e15505"),
    title: "Reject return statement in static block even when allowReturnOutsideFunction is true",
    testFiles: ["test/tests-class-features-2022.js"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./acorn/dist/acorn.mjs";
      assert.throws(() => parse("class C { static { return 1; } }", { ecmaVersion: 2022, allowReturnOutsideFunction: true }));
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "HeldOut",
    sha: resolveSha("551a680"),
    title: "Fix the format of bigint property on non-decimal bigint literal",
    testFiles: ["test/tests-bigint.js"],
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { parse } from "./acorn/dist/acorn.mjs";
      const ast = parse("0x10n", { ecmaVersion: 2022 });
      assert.equal(ast.body[0].expression.bigint, "16");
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

export function runReportedTest(dir) {
  const r = spawnSync(process.execPath, ["test/run.js"], {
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
  const tmpBase = fs.mkdtempSync(resolve("dist/acorn-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(c, `${c.sha}^`, parentDir, true);
      exportTree(c, c.sha, fixedDir, false);
      const pTest = runReportedTest(parentDir);
      const fTest = runReportedTest(fixedDir);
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
