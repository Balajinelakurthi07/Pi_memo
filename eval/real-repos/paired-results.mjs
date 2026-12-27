import fs from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const [dateDir, validatorDir, msDir] = process.argv.slice(2);
const studies = [
	{ dir: dateDir, repo: "date-fns/date-fns", issues: [4665, 4592, 4591, 4270, 4556], ledger: "work/.pi-memo/learning.jsonl" },
	{ dir: validatorDir, repo: "validatorjs/validator.js", issues: [2502, 2534, 2556], ledger: "learning/.pi-memo/learning.jsonl" },
	{ dir: msDir, repo: "vercel/ms", issues: [117], ledger: "learning/.pi-memo/learning.jsonl" },
];
for (const { dir, repo, issues, ledger } of studies) {
	if (!dir) continue;
	const rows = JSON.parse(fs.readFileSync(join(dir, "results.json"), "utf8"));
	const learning = fs.readFileSync(join(dir, ledger), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
	const recordedLearning = rows.filter(row => row.arm === "train").reduce((cost,row) => cost + row.tokens, 0) +
		learning.reduce((cost, row) => cost + (row.tokens ?? 0), 0);
	for (const issue of issues) {
		const pair = ["off","on"].map(arm => rows.findLast(row => row.issue === issue && arm === row.arm));
		if (pair.some(row => !row)) continue;
		const [off,on] = pair;
		let independent = true;
		if (repo === "date-fns/date-fns" && issue !== 4556) {
			const score = spawnSync(process.execPath, ["eval/date-fns/score-patches.mjs",dir,String(issue)], { encoding:"utf8" });
			if (score.status !== 0) throw Error(score.stderr);
			independent = JSON.parse(score.stdout).every(row => row.failed === 0);
		}
		const bothPass = independent && pair.every(row => row.sourceChanged && row.before.exitCode !== 0 &&
			row.after.exitCode === 0 && row.verification === "verified" && row.tokens > 0);
		const delivered = row => row.events.some(event => event.type === "rule_injected");
		const comparable = off.prompt === on.prompt && off.model === on.model && !delivered(off) && delivered(on);
		console.log(JSON.stringify({ repo, issue, model: on.model ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
			noRule: off.tokens, rule: on.tokens, ruleDelivered: delivered(on), bothPass, comparable, recordedLearning,
			eligible: comparable && bothPass && off.tokens > on.tokens }));
	}
}
