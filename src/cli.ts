#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { readRuleFile } from "./memory/rule-file.js";
import { utility } from "./memory/utility.js";
import { LocalSandbox } from "./sandbox/local-sandbox.js";
import { DockerSandbox } from "./sandbox/docker-sandbox.js";
import { verificationResult } from "./guards/test-evidence.js";
import { auditPaths } from "./memory/path-audit.js";
import { auditInstructions } from "./memory/instructions.js";
import { readScripts, inspectEvidence } from "./memory/script-check.js";
import { parseRulesMarkdown } from "./memory/retriever.js";
import { serve, consolidate } from "./studio.js";
import { createInterface } from "node:readline/promises";
import * as fsSync from "node:fs";
import * as path from "node:path";
import {
	createHarness,
	type HarnessEvent,
	type HarnessMode,
	type HarnessSandboxKind,
} from "./core/harness.js";
import { getDefaultRateLimiter } from "./core/llm-boundary.js";
import { distillRulesFromEpisodes } from "./memory/pattern-distiller.js";
import { formatSession, readMemorySummary, readSessionHistory } from "./memory/session-store.js";
import { getProvider, listProviders } from "./providers/registry.js";

type Subcommand = "verify" | "audit" | "chat" | "serve" | "run" | "distill" | "memory" | "history" | "help";

interface CliArgs {
	subcommand: Subcommand;
	prompt: string;
	dir: string;
	sessionId?: string;
	autoDistill: boolean;
	checksOnly: boolean;
	paths: boolean;
	requireTests: boolean;
	instructions?: string;
	rulesFile?: string;
	shellFile?: string;
	base: string;
	provider: string;
	model: string;
	sandbox: HarnessSandboxKind;
	contextBudget?: number;
	maxTurns: number;
	mode: HarnessMode;
	verifyCmd?: string;
	rpm: number;
	json: boolean;
	quiet: boolean;
}

function loadDotEnv(): void {
	const envPath = path.join(process.cwd(), ".env");
	try {
		const raw = fsSync.readFileSync(envPath, "utf-8");
		for (const line of raw.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("#")) continue;
			const eqIdx = trimmed.indexOf("=");
			if (eqIdx === -1) continue;
			const key = trimmed.slice(0, eqIdx).trim();
			let val = trimmed.slice(eqIdx + 1).trim();
			if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
				val = val.slice(1, -1);
			}
			if (key && process.env[key] === undefined) {
				process.env[key] = val;
			}
		}
	} catch {
		// .env is optional; never fail if missing
	}
}

function printHelp(): void {
	console.log(`Pi-Memo CLI

Usage:
  pi-memo chat --dir <path> [--id <session-id>] [--auto-distill]
  pi-memo serve --dir <path> [--auto-distill]
  pi-memo run     --dir <path> --mode <baseline|guards|compaction|full> --provider <name> --model <id> --sandbox <local|docker> --prompt "<task>"
  pi-memo distill --dir <path> --provider <name> --model <id>   (draft only)
  pi-memo memory  --dir <path>
  pi-memo verify --dir <trusted-checkout> --verify-cmd "<command>" [--require-tests] [--json]
  pi-memo audit --dir <path> [--rules <rules.md|rules.yaml>] [--json]
  pi-memo audit --dir <path> --shell-file agent.sh [--base HEAD] [--json]
  pi-memo audit --dir <path> --instructions AGENTS.md [--base HEAD] [--json]
  pi-memo history --dir <path> [--id <session-id>]

Options:
  --dir <path>             Workspace directory (default: cwd)
  --paths                  Check literal paths in the committed instructions and Git tree at --base
  --require-tests          Require passing tests in a recognized summary (Node TAP or pytest)
  --checks-only            Replace the shell tool with the configured check (trusted workspaces only)
  --auto-distill           Draft rules after verified full runs for review
  --mode <mode>            Harness mode: baseline | guards | compaction | full (default: full)
  --provider <name>        LLM provider: ${listProviders().join(" | ")} (default: google)
  --model <id>             Model identifier (default: gemini-flash-latest)
  --sandbox <kind>         Sandbox kind: local | docker (default: local)
  --context-budget <num>   Compaction token budget (default: 12000 for ollama, 40000 for cloud)
  --max-turns <num>        Maximum turns before stopping (default: 25)
  --verify-cmd <cmd>       Explicit verification command for VerificationGate
  --rpm <num>              Requests per minute limit for rate-limited providers (default: 13)
  --prompt "<task>"        Task prompt for 'run'
  --quiet, -q              Suppress real-time event streaming
  --json                   Output JSON summary
  -h, --help               Show this help message`);
}

function parseArgs(argv: string[]): CliArgs {
	let subcommand: Subcommand = "run";
	let startIdx = 0;

	const first = argv[0];
	if (
		first === "verify" ||
		first === "audit" ||
		first === "chat" ||
		first === "serve" ||
		first === "run" ||
		first === "distill" ||
		first === "memory" ||
		first === "history"
	) {
		subcommand = first;
		startIdx = 1;
	} else if (first === "help" || first === "--help" || first === "-h") {
		subcommand = "help";
		startIdx = 1;
	}

	let prompt = "";
	let dir = process.cwd();
	let sessionId: string | undefined;
	let autoDistill = false;
	let checksOnly = false;
	let paths = false,
		requireTests = false;
	let instructions: string | undefined;
	let rulesFile: string | undefined;
	let shellFile: string | undefined;
	let base = "HEAD";
	let provider = "google";
	let model = "gemini-flash-latest";
	let sandbox: HarnessSandboxKind = "local";
	let contextBudget: number | undefined;
	let maxTurns = 25;
	let mode: HarnessMode = "full";
	let verifyCmd: string | undefined;
	let rpm = Number(process.env.GEMINI_RPM) || 13;
	let json = false;
	let quiet = false;
	const positional: string[] = [];

	for (let i = startIdx; i < argv.length; i++) {
		const token = argv[i];
		switch (token) {
			case "--help":
			case "-h":
				subcommand = "help";
				break;
			case "--prompt":
				prompt = argv[++i] ?? "";
				break;
			case "--shell-file":
			case "--rules":
			case "--instructions":
			case "--base": {
				const v = argv[++i];
				if (!v || v.startsWith("-")) throw Error("Expected a value after " + token);
				if (token === "--base") base = v;
				else if (token === "--shell-file") shellFile = v;
				else if (token === "--rules") rulesFile = path.resolve(v);
				else instructions = v;
				break;
			}
			case "--paths":
				paths = true;
				break;
			case "--require-tests":
				requireTests = true;
				break;
			case "--checks-only":
				checksOnly = true;
				break;
			case "--auto-distill":
				autoDistill = true;
				break;
			case "--id":
				sessionId = argv[++i] ?? "";
				break;
			case "--dir":
				dir = argv[++i] ?? dir;
				break;
			case "--provider": {
				const val = argv[++i] ?? "";
				getProvider(val);
				provider = val.trim().toLowerCase();
				break;
			}
			case "--model":
				model = argv[++i] ?? model;
				break;
			case "--sandbox": {
				const val = argv[++i];
				if (val === "local" || val === "docker") {
					sandbox = val;
				} else {
					throw new Error(`Invalid --sandbox "${val}". Expected: local | docker`);
				}
				break;
			}
			case "--context-budget": {
				const parsed = Number(argv[++i]);
				if (!Number.isFinite(parsed) || parsed <= 0) {
					throw new Error(`Invalid --context-budget value. Expected a positive number.`);
				}
				contextBudget = parsed;
				break;
			}
			case "--max-turns": {
				const parsed = Number.parseInt(argv[++i] ?? "", 10);
				if (!Number.isFinite(parsed) || parsed <= 0) {
					throw new Error(`Invalid --max-turns value. Expected a positive integer.`);
				}
				maxTurns = parsed;
				break;
			}
			case "--rpm":
				rpm = Number(argv[++i] ?? rpm) || 13;
				break;
			case "--mode": {
				const val = argv[++i];
				if (val === "full" || val === "guards" || val === "compaction" || val === "baseline") {
					mode = val;
				} else {
					throw new Error(`Invalid --mode "${val}". Expected: baseline | guards | compaction | full`);
				}
				break;
			}
			case "--distill":
				subcommand = "distill";
				break;
			case "--show-memory":
				subcommand = "memory";
				break;
			case "--show-history":
				subcommand = "history";
				break;
			case "--verify-cmd":
				verifyCmd = argv[++i];
				break;
			case "--json":
				json = true;
				break;
			case "--quiet":
			case "-q":
				quiet = true;
				break;
			default:
				if (token.startsWith("--")) throw Error("Unknown option " + token);
				positional.push(token);
				break;
		}
	}

	return {
		subcommand,
		prompt: prompt || positional.join(" ").trim(),
		dir: path.resolve(dir),
		sessionId,
		instructions,
		rulesFile,
		shellFile,
		base,
		autoDistill,
		checksOnly,
		paths,
		requireTests,
		provider,
		model,
		sandbox,
		contextBudget,
		maxTurns,
		mode,
		verifyCmd,
		rpm,
		json,
		quiet,
	};
}

const ANSI = {
	reset: "\x1b[0m",
	dim: "\x1b[2m",
	cyan: "\x1b[36m",
	green: "\x1b[32m",
	yellow: "\x1b[33m",
	red: "\x1b[31m",
	magenta: "\x1b[35m",
	blue: "\x1b[34m",
};

function createLiveEventLogger(): (event: HarnessEvent) => void {
	return (event) => {
		switch (event.type) {
			case "turn_start":
				process.stdout.write(`${ANSI.cyan}[Turn ${event.turn}/${event.maxTurns}]${ANSI.reset}\n`);
				break;
			case "tool_call":
				process.stdout.write(
					`  ${ANSI.blue}-> ${event.toolName}${ANSI.reset} ${ANSI.dim}${event.argsSummary}${ANSI.reset}\n`,
				);
				break;
			case "tool_result": {
				const statusColor = event.isError ? ANSI.red : ANSI.green;
				const statusText = event.isError ? "ERR" : "OK";
				process.stdout.write(
					`  ${statusColor}<- ${event.toolName} [${statusText}]${ANSI.reset} ${ANSI.dim}(${event.durationMs}ms)${ANSI.reset}\n`,
				);
				break;
			}
			case "loop_block":
				process.stdout.write(`  ${ANSI.yellow}[Loop Block @ T${event.turn}]${ANSI.reset} ${event.reason}\n`);
				break;
			case "compaction":
				process.stdout.write(
					`  ${ANSI.magenta}[Compaction S${event.stage ?? "?"} @ T${event.turn}]${ANSI.reset} ${event.tokensBefore} -> ${event.tokensAfter} tokens\n`,
				);
				break;
			case "rule_injected":
				process.stdout.write(
					`  ${ANSI.magenta}[Rules @ T${event.turn}]${ANSI.reset} ${event.ruleIds.join(", ")}\n`,
				);
				break;
			case "assistant_text":
				process.stdout.write(`${ANSI.dim}${event.text}${ANSI.reset}\n`);
				break;
		}
	};
}

async function main() {
	loadDotEnv();
	const args = parseArgs(process.argv.slice(2));

	if (args.subcommand === "help") {
		printHelp();
		return;
	}

	if (args.subcommand === "verify") {
		if (!args.verifyCmd?.trim()) throw Error("Specify an explicit --verify-cmd in a trusted checkout.");
		const executor =
			args.sandbox === "docker" ? new DockerSandbox({ rootDir: args.dir }) : new LocalSandbox(args.dir);
		try {
			const result = await executor.exec(args.verifyCmd, 20000);
			const outcome = verificationResult(result, args.requireTests);
			if (args.json) console.log(JSON.stringify({ ...result, ...outcome }));
			else {
				console.log([result.stdout, result.stderr].join("\n").trim());
				console.log(
					"Shell exit " +
						result.exitCode +
						" · " +
						(outcome.passed ? "verified" : "failed · " + outcome.reason),
				);
			}
			if (!outcome.passed) process.exitCode = 1;
		} finally {
			await executor.dispose();
		}
		return;
	}
	if (args.subcommand === "audit" && args.shellFile) {
		if (args.paths || args.instructions || args.rulesFile) {
			throw Error("--shell-file selects a separate audit mode");
		}
		const file = args.shellFile;
		if (!/^[\w.-]+(?:\/[\w.-]+)*\.sh$/.test(file) ||
			file.split("/").some(part => part === "." || part === "..")) {
			throw Error("Use a repository-relative .sh path");
		}
		const git = (...params: string[]) => execFileSync("git", params, {
			cwd: args.dir, encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
			stdio: ["ignore", "pipe", "pipe"], timeout: 10000,
		});
		const base = git("rev-parse", "--verify", "--end-of-options", args.base + "^{commit}").trim();
		const entry = git("ls-tree", base, "--", file);
		if (!/^100(?:644|755) blob /m.test(entry)) {
			throw Error("Shell audit requires a regular file tracked at the selected revision");
		}
		const script = git("cat-file", "blob", base + ":" + file);
		const check = spawnSync("/bin/sh", ["-n"], {
			input: script, encoding: "utf8", env: {}, timeout: 5000,
		});
		if (check.error) throw check.error;
		const report = {
			base,
			file,
			check: "Host /bin/sh syntax",
			shebang: script.startsWith("#!") ? script.split("\n", 1)[0] : null,
			passed: check.status === 0,
			diagnostic: check.stderr.trim(),
		};
		if (args.json) console.log(JSON.stringify(report, null, 2));
		else console.log(report.passed ? "Shell syntax passed · " + file : report.diagnostic);
		if (!report.passed) process.exitCode = 1;
		return;
	}
	if (args.subcommand === "audit" && args.paths) {
		if (!args.instructions) throw Error("--paths requires --instructions");
		const report = auditPaths(args.dir, args.instructions, args.base);
		const missing = report.items.filter((r) => !r.exists);
		if (args.json) console.log(JSON.stringify(report, null, 2));
		else {
			console.log("Tracked paths · " + report.doc + " at " + report.base.slice(0, 10));
			for (const r of missing)
				console.log(
					"L" +
						r.line +
						"  " +
						r.path +
						"  ·  absent" +
						(r.suggestions.length ? "  ·  inspect " + r.suggestions.join(", ") : ""),
				);
			console.log(
				report.items.length +
					" checked · " +
					missing.length +
					" absent from Git. Suggestions require review.",
			);
		}
		if (missing.length) process.exitCode = 1;
		return;
	}
	if (args.subcommand === "audit" && args.instructions) {
		const report = await auditInstructions(args.dir, args.instructions, args.base);
		if (args.json) console.log(JSON.stringify(report, null, 2));
		else {
			console.log(
				"Instruction audit · " + args.instructions + " · " + report.base.slice(0, 10) + " → working tree",
			);
			for (const item of report.items)
				console.log(
					[
						item.line + "  " + item.command,
						item.status,
						...item.changed,
						...item.missing,
						...item.cosmetic,
						...item.workspace.map((w) => "workspace: " + w),
					].join("  ·  "),
				);
			if (!report.items.length) console.log("No supported literal npm run references.");
			console.log(
				report.items.length +
					" checked · " +
					report.items.filter((x) => x.withheld).length +
					" require review",
			);
		}
		if (report.items.some((x) => x.withheld)) process.exitCode = 1;
		return;
	}
	if (args.subcommand === "audit") {
		const filename = args.rulesFile ?? path.join(args.dir, ".pi-memo", "rules.md");
		const md = fsSync.readFileSync(filename, "utf8");
		const rules = args.rulesFile ? readRuleFile(md, filename) : parseRulesMarkdown(md).map(rule => ({ ...rule, requiredPaths: [] }));
		const scripts = await readScripts(args.dir);
		const checks = await Promise.all(
			rules.map(async (rule) => {
				const { status, missing, changed, withheld, cosmetic, workspace } = await inspectEvidence(
					args.dir,
					rule,
					scripts,
				);
				const missingPaths = rule.requiredPaths.filter(file => !fsSync.existsSync(path.join(args.dir, file)));
				const u = await utility(args.dir, rule);
				return {
					id: rule.id,
					status: u.status === "retired" ? "retired" : missingPaths.length ? "missing" : status,
					missing: [...missing, ...missingPaths],
					changed,
					withheld: withheld || missingPaths.length > 0 || u.status === "retired",
					cosmetic,
					workspace,
					utility: u,
				};
			}),
		);
		if (args.json) console.log(JSON.stringify(checks));
		else if (!checks.length) console.log("No rules found.");
		else
			for (const c of checks)
				console.log(
					[
						c.id,
						c.status,
						c.utility.status +
							" · " +
							c.utility.helpful +
							" helpful · " +
							c.utility.harmful +
							" harmful · " +
							c.utility.unknown +
							" unknown",
						...c.missing,
						...c.changed,
						...c.cosmetic,
						...c.workspace,
					].join(" · "),
				);
		if (checks.some((c) => c.withheld)) process.exitCode = 1;
		return;
	}
	if (args.subcommand === "memory") {
		const mem = await readMemorySummary(args.dir);
		console.log(`Episodes recorded: ${mem.episodeCount}`);
		console.log(mem.rulesMarkdown);
		return;
	}

	if (args.subcommand === "history") {
		if (args.sessionId !== undefined) {
			console.log(await formatSession(args.dir, args.sessionId));
			return;
		}
		const sessions = await readSessionHistory(args.dir);
		if (sessions.length === 0) {
			console.log("No saved sessions in .pi-memo/sessions/.");
		} else {
			for (const s of sessions) {
				const date = s.timestamp ? new Date(s.timestamp).toISOString() : "unknown";
				console.log(
					`${s.id} | ${date} | ${s.outcome} | ${s.verification ?? "unknown"} | ${s.provider}/${s.model} | turns=${s.turns} | tokens=${s.totalTokens} | ${s.prompt.slice(0, 60)}`,
				);
			}
		}
		return;
	}

	const providerAdapter = getProvider(args.provider);
	const apiKey = providerAdapter.getApiKey();
	if (providerAdapter.requiresApiKey && !apiKey) {
		throw new Error(
			`Missing API key for provider "${args.provider}". Supported providers: ${listProviders().join(", ")}.`,
		);
	}

	getDefaultRateLimiter().setMaxRequestsPerMinute(args.rpm);

	if (args.subcommand === "distill") {
		const rules = await distillRulesFromEpisodes({
			draft: true,
			rootDir: args.dir,
			fastModel: { provider: args.provider, id: args.model },
			apiKey,
			streamFn: providerAdapter.streamFn,
		});
		if (args.json) {
			console.log(JSON.stringify({ rules }, null, 2));
		} else if (rules.length === 0) {
			console.log("No recurring patterns qualified for distillation.");
		} else {
			console.log("Drafts saved in .pi-memo/candidates.md. Review in Studio before use.");
			for (const r of rules) {
				console.log(`[${r.id}] ${r.prescription} (confidence: ${r.confidence.toFixed(2)})`);
			}
		}
		return;
	}

	const promptText = args.prompt || "Fix the bug in math.ts and verify with node math.test.mjs.";
	const config = {
		mode: args.mode,
		provider: args.provider,
		model: args.model,
		sandbox: args.sandbox,
		rootDir: args.dir,
		contextBudget: args.contextBudget,
		maxTurns: args.maxTurns,
		verifyCmd: args.verifyCmd,
		checksOnly: args.checksOnly,
		requireTests: args.requireTests,
		rpm: args.rpm,
		apiKey,
	};
	const auto = args.autoDistill;
	if (args.subcommand === "serve") return serve(config, auto);
	const logger = args.quiet || args.json ? undefined : createLiveEventLogger();
	if (args.subcommand === "chat") {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		let parentId = args.sessionId;
		try {
			while (true) {
				const prompt = (await rl.question("Pi-Memo > ")).trim();
				if (prompt === "/exit") break;
				if (prompt === "/new") {
					parentId = undefined;
					continue;
				}
				if (!prompt) continue;
				const result = await createHarness({ ...config, parentId, onEvent: logger }).run(prompt);
				parentId = path.basename(result.sessionPath!).slice(-14, -6);
				console.log(parentId, result.outcome, result.verification);
				if (auto && config.mode === "full" && result.verification === "verified") await consolidate(config);
			}
		} finally {
			rl.close();
		}
		return;
	}
	const harness = createHarness({ ...config, parentId: args.sessionId, onEvent: logger });

	const result = await harness.run(promptText);
	if (result.outcome !== "success" || (args.requireTests && result.verification !== "verified"))
		process.exitCode = 1;

	if (auto && config.mode === "full" && result.verification === "verified") await consolidate(config);
	if (args.json) {
		const { messages: _messages, ...summary } = result;
		console.log(JSON.stringify(summary));
	} else {
		console.log(
			`Outcome: ${result.outcome} | Check: ${result.verification} | Turns: ${result.turns} | Messages: ${result.messages.length}`,
		);
		console.log(
			`Tokens: ${result.totalTokens} | Loop blocks: ${result.loopBlocks} | Verification retries: ${result.verificationRetries} | Rules injected: ${result.rulesInjected}`,
		);
		if (result.sessionPath) {
			console.log(`Session saved: ${result.sessionPath}`);
		}
	}
}

main().catch((err) => {
	console.error("Fatal error:", err);
	process.exit(1);
});
