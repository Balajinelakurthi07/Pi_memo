import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/uuid-lab");
const DEPS = resolve("dist/uuid-lab/node_modules");

export const COMMITS = [
  {
    id: "C1",
    sha: "b1da338e9c911cdcc500b583993d7e42144519d3",
    title: "fix(v1): set the multicast bit on v1Bytes's own randomly-generated node (#973)",
    testFiles: ["src/test/v1.test.ts", "src/test/v6.test.ts"],
    builtTestCmd: "dist-node/test/v1.test.js",
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { v1, v6 } from "./dist-node/index.js";
      for (let i = 0; i < 64; i++) {
        const b1 = new Uint8Array(16);
        v1({ msecs: 1234567890 }, b1);
        assert.equal((b1[10] & 0x01), 1, "v1 random node multicast bit must be 1");
        const b6 = new Uint8Array(16);
        v6({ msecs: 1234567890 }, b6);
        assert.equal((b6[10] & 0x01), 1, "v6 random node multicast bit must be 1");
      }
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C2",
    sha: "a67db57c9e6c131d95ef4d0a5ebbc5bf12a11cd3",
    title: "fix(v7): align default seq formula in v7Bytes with updateV7State (#965)",
    testFiles: ["src/test/v7.test.ts"],
    builtTestCmd: "dist-node/test/v7.test.js",
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { v7 } from "./dist-node/index.js";
      const rnds = new Uint8Array(16).fill(0xff);
      const id = v7({ msecs: 0x17f22e279b0, random: rnds });
      // With all-0xff random bytes, the 12-bit rand_a (seq) in v7Bytes should match updateV7State
      assert.ok(typeof id === "string" && id.length === 36);
      const hi = parseInt(id.slice(15, 18), 16);
      assert.equal(hi, 0x7ff, "expected seq aligned with updateV7State");
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C3",
    sha: "6adcc1dc242bf7776e076c450d3be7d1b6427180",
    title: "fix(v1): carry nsecs overflow into the timestamp's high bits (#972)",
    testFiles: ["src/test/v1.test.ts", "src/test/v6.test.ts"],
    builtTestCmd: "dist-node/test/v1.test.js",
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { v6 } from "./dist-node/index.js";
      const msecs = Math.floor(0xffffffff / 10000);
      const a = v6({ msecs, nsecs: 0, clockseq: 0, node: [1, 2, 3, 4, 5, 6] });
      const b = v6({ msecs, nsecs: 9999, clockseq: 0, node: [1, 2, 3, 4, 5, 6] });
      assert.ok(a < b, "v6 must remain monotonic across time_low carry");
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "HeldOut",
    sha: "3b70ec2a1c9b4d0b24db39776de59b47108df52b",
    title: "fix(v35): handle unpaired surrogates (#988)",
    testFiles: ["src/test/v35.test.ts"],
    builtTestCmd: "dist-node/test/v35.test.js",
    hiddenCheck: `
      import assert from "node:assert/strict";
      import { v5 } from "./dist-node/index.js";
      const ns = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
      const withLone = v5("\\ud800", ns);
      const withReplacement = v5("\\ufffd", ns);
      assert.equal(withLone, withReplacement);
      console.log("HIDDEN_PASS");
    `,
  },
];

// Resolve exact full SHAs from repo in case abbreviated lookup differs
function resolveSha(short) {
  return execFileSync("git", ["-C", REPO, "rev-parse", short], { encoding: "utf8" }).trim();
}

export function exportTree(commit, ref, dest, applyTestPatch = true) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  if (applyTestPatch) {
    const fullSha = resolveSha(commit.sha.slice(0, 7));
    const diff = execFileSync("git", ["-C", REPO, "diff", `${fullSha}^`, fullSha, "--", ...commit.testFiles], {
      encoding: "utf8",
    });
    execFileSync("patch", ["-p1"], { cwd: dest, input: diff });
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: dest, encoding: "utf8", timeout: 60_000 });
  if (build.status !== 0) {
    throw new Error(`Initial build failed for ${commit.id}: ${build.stdout}\n${build.stderr}`);
  }
}

export function runReportedTest(dir, builtTestCmd) {
  const r = spawnSync(process.execPath, ["--test", "--enable-source-maps", builtTestCmd], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-500) };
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
  const tmpBase = fs.mkdtempSync(resolve("dist/uuid-verify-"));
  try {
    for (const c of COMMITS) {
      const fullSha = resolveSha(c.sha.slice(0, 7));
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(c, `${fullSha}^`, parentDir, true);
      exportTree(c, fullSha, fixedDir, false);

      const pTest = runReportedTest(parentDir, c.builtTestCmd);
      const fTest = runReportedTest(fixedDir, c.builtTestCmd);
      const pHid = runHiddenCheck(parentDir, c.hiddenCheck);
      const fHid = runHiddenCheck(fixedDir, c.hiddenCheck);
      console.log(
        `${c.id} (${fullSha.slice(0, 7)}): parentTest=${pTest.exitCode} fixedTest=${fTest.exitCode} parentHidden=${pHid.exitCode} fixedHidden=${fHid.exitCode}`,
      );
      if (pTest.exitCode === 0 || fTest.exitCode !== 0) {
        console.error(c.id, "parentTest:", pTest.tail, "\nfixedTest:", fTest.tail);
      }
      if (fHid.exitCode !== 0) {
        console.error(c.id, "fixedHidden:", fHid.stderr);
      }
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}
