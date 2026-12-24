import { auditPaths } from "../dist/memory/path-audit.js";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const repos = [
	[
		"ZJU-PL/pyflow",
		"0128cfd98dccabf86b82d37e0ca956e1ed8852ba",
		"AGENTS.md",
		"tests/ifds",
		"tests/analysis/ifds",
	],
	[
		"replicate/cog",
		"ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2",
		"AGENTS.md",
		"python/cog/base_predictor.py",
		"python/cog/predictor.py",
	],
	[
		"AkaraChen/aghub",
		"2a846f29fb144c9e738f1c79a4a9f17c2f5d0c19",
		"CLAUDE.md",
		"crates/core/src/agents",
		"crates/agents/src/agents",
	],
];
const reports = [];
for (const [repo, sha, doc, target, replacement] of repos) {
	const report = auditPaths(join(process.argv[2] ?? ".", repo.split("/")[1]), doc, sha);
	const hit = report.items.find((r) => r.path === target && !r.exists);
	assert.ok(hit, repo);
	console.log(repo, report.items.length, report.items.filter((i) => !i.exists).length, hit);
	reports.push({ repo, target, replacement, ...report });
}
await writeFile("eval/artifacts/path-study.json", JSON.stringify(reports, null, 2) + "\n");
