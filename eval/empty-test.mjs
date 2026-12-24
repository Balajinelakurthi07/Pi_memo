import { inspectEvidence } from "../dist/memory/script-check.js";
import { createHarness } from "../dist/core/harness.js";
import { createMockStreamFn } from "../dist/core/llm-boundary.js";
import { testEvidence } from "../dist/guards/test-evidence.js";
import { checkPaths } from "../dist/memory/path-audit.js";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, execSync } from "node:child_process";

assert.equal(testEvidence("1 passed in 0.04s"), undefined);
for (const log of [
	"",
	"no tests ran in 0.01s",
	"1 failed, 1 passed in 0.04s",
	"# tests 2\n# pass 0\n# fail 0",
	"1 passed in 0.04s\nERROR: file or directory not found",
	"no tests collected",
])
	assert.ok(testEvidence(log));
const docs =
	"Run `pytest tests/not_here tests/ok.py` and use `https://invalid/path` or `tests/../abc`.\n`tests/other/file.py`";
const items = checkPaths(docs, ["tests/ok.py", "tests/new/file.py"]);
assert.equal(items.length, 3);
assert.deepEqual(
	items.map((i) => i.exists),
	[false, true, false],
);
assert.deepEqual(items[2].suggestions, ["tests/new/file.py"]);
const rootDir = await mkdtemp(join(tmpdir(), "pi-no-tests-"));
try {
	const results = [];
	const test = async (cmd, requireTests, expected) => {
		const result = await createHarness({
			rootDir,
			provider: "scripted",
			model: "scripted",
			mode: "full",
			verifyCmd: cmd,
			requireTests,
			maxVerificationRetries: 0,
			streamFn: createMockStreamFn([
				{
					role: "assistant",
					content: [{ type: "text", text: "Done" }],
					timestamp: Date.now(),
					stopReason: "stop",
				},
			]),
		}).run("Check this workspace");
		console.log(requireTests ? "Require test evidence" : "Exit status only", cmd, result.verification);
		results.push({ cmd, requireTests, outcome: result.outcome, verification: result.verification });
		assert.equal(result.verification, expected);
		assert.equal(result.outcome, expected === "verified" ? "success" : "failure");
	};
	const node = "node --test --test-reporter=tap";
	const cli = () =>
		spawnSync(
			process.execPath,
			["dist/cli.js", "verify", "--dir", rootDir, "--verify-cmd", node, "--require-tests", "--json"],
			{ encoding: "utf8" },
		);
	const empty = cli();
	assert.equal(empty.status, 1);
	assert.equal(JSON.parse(empty.stdout).exitCode, 0);
	assert.equal(JSON.parse(empty.stdout).passed, false);
	await test(node, false, "verified");
	await test(node, true, "failed");
	await writeFile(join(rootDir, "ok.test.mjs"), 'import test from "node:test";test("ok",()=>{});');
	await test(node, true, "verified");
	assert.equal(cli().status, 0);
	await writeFile(
		join(rootDir, "ok.test.mjs"),
		'import test from "node:test";test("bad",()=>{throw Error("wrong")});',
	);
	await test(node + " | tail -n 10", true, "failed");
	await mkdir(join(rootDir, "tests/analysis/ifds"), { recursive: true });
	const before = await inspectEvidence(rootDir, { prescription: "Run pytest tests/ifds." }, {});
	assert.equal(before.withheld, true);
	assert.deepEqual(before.missing, ["tests/ifds"]);
	assert.equal(
		(await inspectEvidence(rootDir, { prescription: "Run pytest -q tests/analysis/ifds." }, {})).status,
		"path-exists",
	);
	if (process.argv.includes("--pytest")) {
		await writeFile(join(rootDir, "tests/analysis/ifds/test_ok.py"), "def test_ok():\n    assert 1 == 1\n");
		const stale = "python -m pytest -q tests/ifds 2>&1 | tail -n 10";
		const current = stale.replace("tests/ifds", "tests/analysis/ifds");
		const logs = [stale, current].map((cmd) => execSync(cmd, { cwd: rootDir, encoding: "utf8" }).trim());
		console.log(logs);
		assert.match(logs[0], /no tests ran/);
		assert.match(logs[1], /1 passed/);
		await test(stale, false, "verified");
		await test(stale, true, "failed");
		await test(current, true, "verified");
		if (process.argv.includes("--record"))
			await writeFile(
				"eval/artifacts/test-evidence.json",
				JSON.stringify(
					{
						node: process.version,
						pytest: execSync("python -m pytest --version", { encoding: "utf8" }).trim(),
						logs,
						results,
					},
					null,
					2,
				) + "\n",
			);
	}
} finally {
	await rm(rootDir, { recursive: true, force: true });
}
