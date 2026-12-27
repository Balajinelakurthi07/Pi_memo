import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/qs-lab");
const DEPS = resolve("dist/qs-lab/node_modules");

export const COMMITS = [
  {
    id: "C1",
    sha: "05a875552a31829825c3ebf8899f280011aa06be",
    title: "[Fix] parse: decode percent-encoded dots case-insensitively",
    hiddenCheck: `
      const assert = require('assert');
      const qs = require('./lib');
      assert.deepStrictEqual(
        qs.parse('a%252eb.c%252ed=1&e%252Ef.g%252Eh=2', { decodeDotInKeys: true }),
        { 'a.b': { 'c.d': '1' }, 'e.f': { 'g.h': '2' } }
      );
      assert.deepStrictEqual(
        qs.parse('a%252eb.c%252ed=1', { allowDots: true, decodeDotInKeys: false }),
        { 'a%2eb': { 'c%2ed': '1' } }
      );
      console.log('HIDDEN_PASS');
    `,
  },
  {
    id: "C2",
    sha: "db33adf7f4a9c19d9891f095480fe80879b250b5",
    title: "[Fix] parse: charsetSentinel: recognize the utf8 sentinel in lowercase hex",
    hiddenCheck: `
      const assert = require('assert');
      const qs = require('./lib');
      assert.deepStrictEqual(qs.parse('utf8=%e2%9c%93&k=%C3%A9', { charsetSentinel: true, charset: 'iso-8859-1' }), { k: 'é' });
      assert.deepStrictEqual(qs.parse('utf8=%26%2310003%3b&k=%E9', { charsetSentinel: true, charset: 'utf-8' }), { k: 'é' });
      console.log('HIDDEN_PASS');
    `,
  },
  {
    id: "C3",
    sha: "44faabb782ec46178df46f5f665cfa68807d79fc",
    title: "[Fix] parse: split on the first = when encoded brackets come after it",
    hiddenCheck: `
      const assert = require('assert');
      const qs = require('./lib');
      assert.deepStrictEqual(qs.parse('next=/search?filter%5Bname%5D=x'), { next: '/search?filter[name]=x' });
      assert.deepStrictEqual(qs.parse('a%5B>=%5D=23'), { a: { '>=': '23' } });
      assert.deepStrictEqual(qs.parse('a=%5Bx]=1'), { 'a=': { x: '1' } });
      console.log('HIDDEN_PASS');
    `,
  },
];

function exportTree(ref, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
}

function runTestParse(dir) {
  return spawnSync("./node_modules/.bin/tape", ["test/parse.js"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
}

function runHidden(dir, script) {
  return spawnSync(process.execPath, ["-e", script], {
    cwd: dir,
    encoding: "utf8",
    timeout: 10_000,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tmpBase = fs.mkdtempSync(resolve("dist/qs-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(`${c.sha}^`, parentDir);
      exportTree(c.sha, fixedDir);

      // Apply ONLY the commit's test/parse.js patch onto parentDir
      const testPatch = execFileSync("git", ["-C", REPO, "diff", `${c.sha}^`, c.sha, "--", "test/parse.js"], {
        encoding: "utf8",
      });
      execFileSync("patch", ["-p1"], { cwd: parentDir, input: testPatch });

      const parentTest = runTestParse(parentDir);
      const fixedTest = runTestParse(fixedDir);
      const parentHidden = runHidden(parentDir, c.hiddenCheck);
      const fixedHidden = runHidden(fixedDir, c.hiddenCheck);

      console.log(
        `${c.id} (${c.sha.slice(0, 7)}): parentTest=${parentTest.status} fixedTest=${fixedTest.status} parentHidden=${parentHidden.status} fixedHidden=${fixedHidden.status}`,
      );
      if (parentTest.status === 0 || fixedTest.status !== 0 || parentHidden.status === 0 || fixedHidden.status !== 0) {
        throw new Error(`Verification failed for ${c.id}`);
      }
    }
    console.log("ALL 3 COMMITS VERIFIED (fail on parent, pass on fix)");
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}
