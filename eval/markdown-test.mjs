import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { auditInstructions } from "../dist/memory/instructions.js";

const dir = await mkdtemp(join(tmpdir(), "pi-instructions-"));
const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
const put = (name, data) => writeFile(join(dir, name), data);
try {
	git("init", "-q");
	await put(
		"AGENTS.md",
		"Use the npm run command below.\n\n`npm run build`\n\n```sh\nnpm run lint\n```\n`npm run bundle`",
	);
	await put(
		"package.json",
		JSON.stringify({
			scripts: { build: "npm run sub", sub: "node build.js", lint: "echo ok", bundle: "npm run pack -w lib" },
		}),
	);
	await put("build.js", "console.log(1)");
	git("add", ".");
	git(
		"-c",
		"user.name=Fixture",
		"-c",
		"user.email=test@example.invalid",
		"-c",
		"commit.gpgsign=false",
		"commit",
		"-qm",
		"fixture",
	);
	await put("build.js", "console.log(2)");
	const report = await auditInstructions(dir, "AGENTS.md", "HEAD");
	assert.deepEqual(
		report.items.map((i) => [i.line, i.status]),
		[
			[3, "changed"],
			[6, "matched"],
			[8, "partial"],
		],
	);
	assert.deepEqual(report.items[0].changed, ["build.js"]);
	assert.deepEqual(report.items[2].missing, []);
	assert.deepEqual(report.items[2].workspace, ["pack"]);
	await assert.rejects(auditInstructions(dir, "AGENTS.md", "not-a-ref"));
	console.log(
		"PASS · Git instruction audit with file edits, fenced commands, ignored prose and workspace limits",
	);
} finally {
	await rm(dir, { recursive: true, force: true });
}
