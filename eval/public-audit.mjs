// Recreate the npm field report from two exact checkouts. No package installation or model.
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { auditInstructions } from "../dist/memory/instructions.js";
import { join } from "node:path";
import assert from "node:assert/strict";
const saved = JSON.parse(await readFile("eval/artifacts/instruction-audit.json", "utf8"));
const result = [];
for (const { repo, doc, tag, head, base } of saved) {
	const root = join(process.argv[2] ?? ".", repo.split("/")[1]);
	assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), head);
	const report = await auditInstructions(root, doc, base);
	result.push({ repo, doc, tag, head, ...report });
	console.log(
		repo,
		report.items.length,
		"references",
		report.items.filter((i) => i.withheld).length,
		"for review",
	);
}
if (process.argv.includes("--record"))
	await writeFile("eval/artifacts/instruction-audit.json", JSON.stringify(result, null, 2) + "\n");
else assert.deepEqual(result, saved);
