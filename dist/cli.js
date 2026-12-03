#!/usr/bin/env node
import * as fsSync from "node:fs";
import * as path from "node:path";
import { createHarness, } from "./core/harness.js";
import { getDefaultRateLimiter } from "./core/llm-boundary.js";
import { distillRulesFromEpisodes } from "./memory/pattern-distiller.js";
import { readMemorySummary, readSessionHistory } from "./memory/session-store.js";
import { getProvider, listProviders } from "./providers/registry.js";
function loadDotEnv() {
    const envPath = path.join(process.cwd(), ".env");
    try {
        const raw = fsSync.readFileSync(envPath, "utf-8");
        for (const line of raw.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#"))
                continue;
            const eqIdx = trimmed.indexOf("=");
            if (eqIdx === -1)
                continue;
            const key = trimmed.slice(0, eqIdx).trim();
            let val = trimmed.slice(eqIdx + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) ||
                (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
            }
            if (key && process.env[key] === undefined) {
                process.env[key] = val;
            }
        }
    }
    catch {
        // .env is optional; never fail if missing
    }
}
function printHelp() {
    console.log(`Pi-Memo CLI

Usage:
  pi-memo run     --dir <path> --mode <baseline|guards|compaction|full> --provider <name> --model <id> --sandbox <local|docker> --prompt "<task>"
  pi-memo distill --dir <path> --provider <name> --model <id>
  pi-memo memory  --dir <path>
  pi-memo history --dir <path>

Options:
  --dir <path>             Workspace directory (default: cwd)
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
function parseArgs(argv) {
    let subcommand = "run";
    let startIdx = 0;
    const first = argv[0];
    if (first === "run" || first === "distill" || first === "memory" || first === "history") {
        subcommand = first;
        startIdx = 1;
    }
    else if (first === "help" || first === "--help" || first === "-h") {
        subcommand = "help";
        startIdx = 1;
    }
    let prompt = "";
    let dir = process.cwd();
    let provider = "google";
    let model = "gemini-flash-latest";
    let sandbox = "local";
    let contextBudget;
    let maxTurns = 25;
    let mode = "full";
    let verifyCmd;
    let rpm = Number(process.env.GEMINI_RPM) || 13;
    let json = false;
    let quiet = false;
    const positional = [];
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
                }
                else {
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
                }
                else {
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
                if (!token.startsWith("--")) {
                    positional.push(token);
                }
                break;
        }
    }
    return {
        subcommand,
        prompt: prompt || positional.join(" ").trim(),
        dir: path.resolve(dir),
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
function createLiveEventLogger() {
    return (event) => {
        switch (event.type) {
            case "turn_start":
                process.stdout.write(`${ANSI.cyan}[Turn ${event.turn}/${event.maxTurns}]${ANSI.reset}\n`);
                break;
            case "tool_call":
                process.stdout.write(`  ${ANSI.blue}-> ${event.toolName}${ANSI.reset} ${ANSI.dim}${event.argsSummary}${ANSI.reset}\n`);
                break;
            case "tool_result": {
                const statusColor = event.isError ? ANSI.red : ANSI.green;
                const statusText = event.isError ? "ERR" : "OK";
                process.stdout.write(`  ${statusColor}<- ${event.toolName} [${statusText}]${ANSI.reset} ${ANSI.dim}(${event.durationMs}ms)${ANSI.reset}\n`);
                break;
            }
            case "loop_block":
                process.stdout.write(`  ${ANSI.yellow}[Loop Block @ T${event.turn}]${ANSI.reset} ${event.reason}\n`);
                break;
            case "compaction":
                process.stdout.write(`  ${ANSI.magenta}[Compaction S${event.stage ?? "?"} @ T${event.turn}]${ANSI.reset} ${event.tokensBefore} -> ${event.tokensAfter} tokens\n`);
                break;
            case "rule_injected":
                process.stdout.write(`  ${ANSI.magenta}[Rules @ T${event.turn}]${ANSI.reset} ${event.ruleIds.join(", ")}\n`);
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
    if (args.subcommand === "memory") {
        const mem = await readMemorySummary(args.dir);
        console.log(`Episodes recorded: ${mem.episodeCount}`);
        console.log(mem.rulesMarkdown);
        return;
    }
    if (args.subcommand === "history") {
        const sessions = await readSessionHistory(args.dir);
        if (sessions.length === 0) {
            console.log("No saved sessions in .pi-memo/sessions/.");
        }
        else {
            for (const s of sessions) {
                const date = s.timestamp ? new Date(s.timestamp).toISOString() : "unknown";
                console.log(`${s.id} | ${date} | ${s.outcome} | ${s.provider}/${s.model} | turns=${s.turns} | tokens=${s.totalTokens} | ${s.prompt.slice(0, 60)}`);
            }
        }
        return;
    }
    const providerAdapter = getProvider(args.provider);
    const apiKey = providerAdapter.getApiKey();
    if (providerAdapter.requiresApiKey && !apiKey) {
        throw new Error(`Missing API key for provider "${args.provider}". Supported providers: ${listProviders().join(", ")}.`);
    }
    getDefaultRateLimiter().setMaxRequestsPerMinute(args.rpm);
    if (args.subcommand === "distill") {
        const rules = await distillRulesFromEpisodes({
            rootDir: args.dir,
            fastModel: { provider: args.provider, id: args.model },
            apiKey,
            streamFn: providerAdapter.streamFn,
        });
        if (args.json) {
            console.log(JSON.stringify({ rules }, null, 2));
        }
        else if (rules.length === 0) {
            console.log("No recurring patterns qualified for distillation.");
        }
        else {
            for (const r of rules) {
                console.log(`[${r.id}] ${r.prescription} (confidence: ${r.confidence.toFixed(2)})`);
            }
        }
        return;
    }
    const promptText = args.prompt || "Fix the bug in math.ts and verify with node math.test.mjs.";
    const harness = createHarness({
        mode: args.mode,
        provider: args.provider,
        model: args.model,
        sandbox: args.sandbox,
        rootDir: args.dir,
        contextBudget: args.contextBudget,
        maxTurns: args.maxTurns,
        verifyCmd: args.verifyCmd,
        rpm: args.rpm,
        apiKey,
        onEvent: args.quiet || args.json ? undefined : createLiveEventLogger(),
    });
    const result = await harness.run(promptText);
    if (args.json) {
        const { messages: _messages, ...summary } = result;
        console.log(JSON.stringify(summary));
    }
    else {
        console.log(`Outcome: ${result.outcome} | Turns: ${result.turns} | Messages: ${result.messages.length}`);
        console.log(`Tokens: ${result.totalTokens} | Loop blocks: ${result.loopBlocks} | Verification retries: ${result.verificationRetries} | Rules injected: ${result.rulesInjected}`);
        if (result.sessionPath) {
            console.log(`Session saved: ${result.sessionPath}`);
        }
    }
}
main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
//# sourceMappingURL=cli.js.map