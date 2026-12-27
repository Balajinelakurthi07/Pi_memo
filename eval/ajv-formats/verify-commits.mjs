import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/ajv-formats-lab");
const DEPS = resolve("dist/ajv-formats-lab/node_modules");

export const COMMITS = [
  {
    id: "C1",
    sha: "bf9ab12333437a9ec4a240633c6fab3b71ea7712",
    title: "Fix uri scheme validation (`foo,bar:baz` is not a valid uri)",
    testFile: "tests/uri_scheme_fix.spec.js",
    testContent: `const assert = require("assert")
const {formats} = require("../dist/formats")

describe("uri scheme validation", () => {
  it("rejects comma in uri scheme in fast mode", () => {
    assert.strictEqual(formats.fast.uri.test("foo,bar:baz"), false)
    assert.strictEqual(formats.fast.uri.test("http://example.com/a,b"), true)
    assert.strictEqual(formats.fast.uri.test("foo+bar-1.0:baz"), true)
  })
})
`,
    hiddenCheck: `
      const assert = require("assert");
      const { formats } = require("./dist/formats");
      assert.strictEqual(formats.fast.uri.test("a,b:c"), false);
      assert.strictEqual(formats.fast.uri.test("foo+bar-1.0:baz"), true);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "C2",
    sha: "3f7dac15f3a1076ce42ab057cf967e2289e79aaa",
    title: "Date-time should validate timezone when strictDate option is true",
    testFile: "tests/strict_date_fix.spec.js",
    testContent: `const assert = require("assert")
const Ajv = require("ajv")
const addFormats = require("../dist").default

describe("strictDate option", () => {
  const ajv = new Ajv({$data: true, strictTypes: false, formats: {allowedUnknown: true}})
  addFormats(ajv, {strictDate: true})

  it("accepts valid date-time with timezone offset", () => {
    assert.strictEqual(ajv.validate({type: "string", format: "date-time"}, "2020-06-19T12:13:14+05:00"), true)
  })

  it("rejects date-time without timezone offset", () => {
    assert.strictEqual(ajv.validate({type: "string", format: "date-time"}, "2020-06-19T12:13:14"), false)
  })

  it("rejects date-time with invalid timezone offset", () => {
    assert.strictEqual(ajv.validate({type: "string", format: "date-time"}, "2020-06-19T12:13:14+26:00"), false)
  })
})
`,
    hiddenCheck: `
      const assert = require("assert");
      const Ajv = require("ajv");
      const addFormats = require("./dist").default;
      const ajv = new Ajv({ strictTypes: false });
      addFormats(ajv, { strictDate: true });
      assert.strictEqual(ajv.validate({ type: "string", format: "date-time" }, "2020-06-19T12:13:14+25:00"), false);
      assert.strictEqual(ajv.validate({ type: "string", format: "date-time" }, "2020-06-19T12:13:14Z"), true);
      console.log("HIDDEN_PASS");
    `,
  },
  {
    id: "HeldOut",
    sha: "86d71ebedb4e1310f24d08faab012c7632127054",
    title: "fix: reject leading zeros in ipv4 and handle negative timezone offsets in time leap seconds",
    testFile: "tests/ipv4_and_time_leap.spec.js",
    testContent: `const assert = require("assert")
const Ajv = require("ajv")
const addFormats = require("../dist").default

describe("ipv4 leading zeros and time leap seconds", () => {
  it("rejects leading zeros in ipv4 octets", () => {
    const ajv = new Ajv({strict: false})
    addFormats(ajv)
    const validate = ajv.compile({format: "ipv4"})
    assert.strictEqual(validate("192.168.0.1"), true)
    assert.strictEqual(validate("192.168.01.1"), false)
    assert.strictEqual(validate("01.02.03.04"), false)
  })

  it("validates leap second with negative timezone offset", () => {
    const ajv = new Ajv({strict: false})
    addFormats(ajv)
    const validate = ajv.compile({format: "time"})
    assert.strictEqual(validate("15:59:60-08:00"), true)
    assert.strictEqual(validate("23:59:60Z"), true)
    assert.strictEqual(validate("00:59:60+01:00"), true)
    assert.strictEqual(validate("22:59:60+00:00"), false)
    assert.strictEqual(validate("12:00:00+25:00"), false)
  })
})
`,
    hiddenCheck: `
      const assert = require("assert");
      const Ajv = require("ajv");
      const addFormats = require("./dist").default;
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      assert.strictEqual(ajv.compile({ format: "ipv4" })("001.0.0.1"), false);
      assert.strictEqual(ajv.compile({ format: "ipv4" })("10.0.0.1"), true);
      assert.strictEqual(ajv.compile({ format: "time" })("18:59:60-05:00"), true);
      assert.strictEqual(ajv.compile({ format: "time" })("12:00:00+00:60"), false);
      console.log("HIDDEN_PASS");
    `,
  },
];

export function exportTree(commit, dest) {
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", commit.ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
  fs.writeFileSync(join(dest, commit.testFile), commit.testContent, "utf8");
  const build = spawnSync("npm", ["run", "build"], { cwd: dest, encoding: "utf8", timeout: 30_000 });
  if (build.status !== 0) {
    throw new Error(`Initial build failed for ${commit.id}: ${build.stdout}\n${build.stderr}`);
  }
}

export function runReportedTest(dir, testFile) {
  const r = spawnSync("npx", ["jest", testFile], { cwd: dir, encoding: "utf8", timeout: 30_000 });
  return { exitCode: r.status ?? 1, tail: (r.stdout || r.stderr || "").slice(-500) };
}

export function runHiddenCheck(dir, script) {
  const r = spawnSync(process.execPath, ["-e", script], { cwd: dir, encoding: "utf8", timeout: 15_000 });
  return { exitCode: r.status ?? 1, stderr: r.stderr || "" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tmpBase = fs.mkdtempSync(resolve("dist/ajv-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree({ ...c, ref: `${c.sha}^` }, parentDir);
      exportTree({ ...c, ref: c.sha }, fixedDir);

      const pTest = runReportedTest(parentDir, c.testFile);
      const fTest = runReportedTest(fixedDir, c.testFile);
      const pHid = runHiddenCheck(parentDir, c.hiddenCheck);
      const fHid = runHiddenCheck(fixedDir, c.hiddenCheck);
      console.log(
        `${c.id} (${c.sha.slice(0, 7)}): parentTest=${pTest.exitCode} fixedTest=${fTest.exitCode} parentHidden=${pHid.exitCode} fixedHidden=${fHid.exitCode}`,
      );
      if (pTest.exitCode === 0 || fTest.exitCode !== 0) {
        console.error(c.id, "parentTest:", pTest.tail, "\nfixedTest:", fTest.tail);
      }
      if (pHid.exitCode === 0 || fHid.exitCode !== 0) {
        console.error(c.id, "parentHidden:", pHid.stderr, "\nfixedHidden:", fHid.stderr);
      }
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}
