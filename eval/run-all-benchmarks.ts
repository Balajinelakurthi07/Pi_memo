import * as fs from "node:fs/promises";
import * as path from "node:path";
import {
	type BenchmarkSuite,
	type CheckpointStore,
	formatBenchmarkTable,
	type ProviderName,
	runBenchmarkSuite,
	type SuiteReport,
} from "./benchmark-runner.js";

const CHECKPOINT_PATH = path.resolve("eval/artifacts/checkpoint.json");
const README_PATH = path.resolve("README.md");
const DISTILLED_RULES_PATH = path.resolve("eval/artifacts/distilled-rules.md");

async function loadDotEnvIfPresent(): Promise<void> {
	try {
		const raw = await fs.readFile(path.resolve(".env"), "utf-8");
		for (const line of raw.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("#")) continue;
			const eqIdx = trimmed.indexOf("=");
			if (eqIdx === -1) continue;
			const key = trimmed.slice(0, eqIdx).trim();
			const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
			if (!(key in process.env)) {
				process.env[key] = val;
			}
		}
	} catch {
		// No .env file present
	}
}

async function loadCheckpoint(): Promise<CheckpointStore> {
	try {
		const raw = await fs.readFile(CHECKPOINT_PATH, "utf-8");
		return JSON.parse(raw) as CheckpointStore;
	} catch {
		return { completed: {}, distilled: {}, suites: {} };
	}
}

async function saveCheckpoint(cp: CheckpointStore): Promise<void> {
	await fs.mkdir(path.dirname(CHECKPOINT_PATH), { recursive: true });
	await fs.writeFile(CHECKPOINT_PATH, JSON.stringify(cp, null, 2), "utf-8");
}

function buildCombinedTable(reports: SuiteReport[]): string {
	const header =
		"| Benchmark | Status | Split | Pass@1 (Baseline -> Full) | Avg Turns (Full) | Token Reduction | Loop Blocks | Verification Retries | Rules Applied |\n" +
		"| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |";

	const lines = reports.map((rep) => {
		const label =
			rep.suite === "terminal-bench"
				? "Terminal-Bench 2.0"
				: rep.suite === "swebench-lite"
					? "SWE-bench Lite"
					: "Long-Horizon Multi-Repo (Local)";

		if (rep.status === "skipped") {
			return `| ${label} | Skipped (${rep.skipReason ?? "Harbor/Docker unavailable"}) | ${rep.trainTasks} train / ${rep.testTasks} test | — | — | — | — | — | — |`;
		}

		const baseline = rep.rows.find((r) => r.configuration === "Baseline");
		const full = rep.rows.find((r) => r.configuration === "Pi-Memo Full (In-Domain)");
		const passStr = baseline && full ? `${baseline.passAt1Pct}% -> ${full.passAt1Pct}%` : "—";
		const turnsStr = full ? String(full.avgTurns) : "—";
		const redStr = full ? `${full.tokenReductionPct}%` : "—";
		const blocksStr = full ? String(full.loopBlocks) : "0";
		const retriesStr = full ? String(full.verificationRetries) : "0";
		const rulesStr = full ? String(full.rulesApplied) : "0";

		return `| ${label} | Completed (${rep.mocked ? "mocked" : "live"}) | ${rep.trainTasks} train / ${rep.testTasks} test | ${passStr} | ${turnsStr} | ${redStr} | ${blocksStr} | ${retriesStr} | ${rulesStr} |`;
	});

	return `${header}\n${lines.join("\n")}`;
}

async function updateReadme(reports: SuiteReport[]): Promise<void> {
	let readme = await fs.readFile(README_PATH, "utf-8");
	let distilledRules = "No distilled rules generated yet.";
	try {
		distilledRules = (await fs.readFile(DISTILLED_RULES_PATH, "utf-8")).trim();
	} catch {
		// keep fallback
	}

	const localReport = reports.find((r) => r.suite === "local");
	const combinedTable = buildCombinedTable(reports);
	const localSplitTable = localReport?.rows.length
		? formatBenchmarkTable(localReport.rows)
		: "_Local suite did not produce rows._";

	const sectionContent = [
		"## Benchmark Results",
		"",
		"### 3-Benchmark Orchestrator Summary (`--rpm 13`, `--n-concurrent 1`)",
		"",
		combinedTable,
		"",
		"### Split-Evaluation Protocol (`D_train` -> Distill `G_t` -> Frozen `D_test` + Cross-Stack Transfer)",
		"",
		localSplitTable,
		"",
		"### Sample Distilled Rules (`G_t` from `eval/artifacts/distilled-rules.md`)",
		"",
		"```markdown",
		distilledRules,
		"```",
		"",
		"### Rate-Limit & Deployment Guide",
		"",
		"- **Gemini Free-Tier Pacing**: All LLM calls (agent turns, Stage 2 compactor, pattern distiller) share a process-wide sliding-window `RateLimiter` in `src/core/llm-boundary.ts` defaulting to `13` RPM (`--rpm 13` / `GEMINI_RPM=13`) with exponential backoff + jitter (up to 5 retries on `429` / `503` respecting `Retry-After`) and `minimal` default thinking budget.",
		"- **CLI Modes**: `--mode baseline | guards | compaction | full`, `--distill` (offline rule extraction), `--rpm <N>`, `--json`.",
		"- **Harbor Benchmarks**: Install Harbor (`pip install harbor`) and start Docker Desktop, then run `npm run bench:all` (resumable via `eval/artifacts/checkpoint.json`).",
	].join("\n");

	const markerIdx = readme.indexOf("## Benchmark Results");
	if (markerIdx !== -1) {
		readme = `${readme.slice(0, markerIdx).trimEnd()}\n\n${sectionContent}\n`;
	} else {
		readme = `${readme.trimEnd()}\n\n${sectionContent}\n`;
	}

	await fs.writeFile(README_PATH, readme, "utf-8");
}

async function main() {
	await loadDotEnvIfPresent();
	const argv = process.argv.slice(2);
	let rpm = Number(process.env.GEMINI_RPM) || 13;
	let provider: ProviderName = "google";
	let model = "gemini-flash-latest";
	let mocked = false;
	let limit: number | undefined;

	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--rpm") rpm = Number(argv[++i] ?? rpm) || 13;
		else if (argv[i] === "--provider") {
			const val = argv[++i];
			if (val === "google" || val === "ollama") provider = val;
			else throw new Error(`Invalid --provider "${val}". Expected: google | ollama`);
		}
		else if (argv[i] === "--model") model = argv[++i] ?? model;
		else if (argv[i] === "--limit") limit = Number(argv[++i]) || undefined;
		else if (argv[i] === "--mock") mocked = true;
	}

	const cp = await loadCheckpoint();
	cp.suites = cp.suites ?? {};

	const suites: BenchmarkSuite[] = ["terminal-bench", "swebench-lite", "local"];
	const reports: SuiteReport[] = [];

	for (const suite of suites) {
		if (cp.suites[suite] && cp.suites[suite].status === "completed") {
			console.log(`[bench:all] Resuming from checkpoint: ${suite} already completed.`);
			reports.push(cp.suites[suite]);
			continue;
		}

		console.log(`\n[bench:all] Running suite: ${suite} (provider=${provider}, model=${model}, --rpm ${rpm}, --n-concurrent 1)...`);
		const report = await runBenchmarkSuite({
			suite,
			rpm,
			nConcurrent: 1,
			provider,
			model,
			mocked,
			limit,
			checkpoint: cp,
			onCheckpointSave: saveCheckpoint,
		});
		cp.suites[suite] = report;
		await saveCheckpoint(cp);
		reports.push(report);
	}

	await updateReadme(reports);
	console.log("\n=== Combined 3-Benchmark Summary ===");
	console.log(buildCombinedTable(reports));
	console.log("\nUpdated README.md ## Benchmark Results.");
}

main().catch((err) => {
	console.error("bench:all failed:", err);
	process.exit(1);
});
