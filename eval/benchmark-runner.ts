import { exec } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { createHarness, type HarnessMode } from "../src/core/harness.js";
import {
	createMockStreamFn,
	getDefaultRateLimiter,
} from "../src/core/llm-boundary.js";
import type {
	AssistantMessage,
	StreamFn,
} from "../src/core/types.js";
import { distillRulesFromEpisodes } from "../src/memory/pattern-distiller.js";
import { getProvider } from "../src/providers/registry.js";

const execAsync = promisify(exec);

export type BenchmarkSuite = "local" | "terminal-bench" | "swebench-lite";
export type ProviderName = string;
export type EvalConfigName =
	| "Baseline"
	| "Guards + Compaction"
	| "Pi-Memo Full (In-Domain)"
	| "Pi-Memo Cross-Stack Transfer";

export interface TaskRunResult {
	taskId: string;
	stack: "node" | "python";
	config: string;
	passed: boolean;
	turns: number;
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
	loopBlocks: number;
	verificationRetries: number;
	rulesApplied: number;
	durationMs: number;
}

export interface ConfigSummaryRow {
	configuration: string;
	protocol: string;
	passAt1Pct: number;
	avgTurns: number;
	avgInputTokens: number;
	tokenReductionPct: number;
	loopBlocks: number;
	verificationRetries: number;
	rulesApplied: number;
}

export interface SuiteReport {
	suite: BenchmarkSuite;
	status: "completed" | "skipped";
	skipReason?: string;
	mocked: boolean;
	rpm: number;
	model: string;
	trainTasks: number;
	testTasks: number;
	distilledRulesCount: number;
	rows: ConfigSummaryRow[];
	taskResults: TaskRunResult[];
}

export interface CheckpointStore {
	completed: Record<string, TaskRunResult>;
	distilled?: Record<string, { rulesCount: number; rulesMarkdown: string }>;
	suites?: Record<string, SuiteReport>;
}

interface LocalTaskSpec {
	id: string;
	stack: "node" | "python";
	split: "train" | "test";
	title: string;
	prompt: string;
	verifyCmd: string;
	setup: (dir: string) => Promise<void>;
	checkPassed: (dir: string) => Promise<boolean>;
	scriptedForMode: (mode: "baseline" | "guards+compaction" | "full" | "transfer") => AssistantMessage[];
}

function mockAssistant(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "toolUse",
	inputTokens = 180,
	outputTokens = 45,
): AssistantMessage {
	return {
		role: "assistant",
		provider: "mock",
		model: "mock-model",
		content,
		stopReason,
		usage: { input: inputTokens, output: outputTokens, totalTokens: inputTokens + outputTokens },
		timestamp: Date.now(),
	};
}

async function initGitRepo(dir: string): Promise<void> {
	await execAsync("git init -q && git config user.email 'bench@pi-memo.local' && git config user.name 'Pi-Memo Bench'", {
		cwd: dir,
	});
	await execAsync("git add -A && git commit -q -m 'init'", { cwd: dir });
}

function buildLocalTasks(): LocalTaskSpec[] {
	const nodeTrain: LocalTaskSpec[] = [
		{
			id: "node-train-1-dist-build",
			stack: "node",
			split: "train",
			title: "Missing dist build before node dist/index.js",
			prompt: "Run the compiled dist/index.js entrypoint and fix any build/test issues.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(
					path.join(dir, "package.json"),
					JSON.stringify({ name: "t1", type: "module", scripts: { build: "mkdir -p dist && cp src.mjs dist/index.mjs" } }),
				);
				await fs.writeFile(path.join(dir, "tsconfig.json"), "{}");
				await fs.writeFile(path.join(dir, "src.mjs"), "export const val = 42;\n");
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { val } from "./dist/index.mjs"; assert.strictEqual(val, 42);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }]),
				mockAssistant([{ type: "toolCall", id: "2", name: "bash", arguments: { command: "npm run build" } }]),
				mockAssistant([{ type: "toolCall", id: "3", name: "bash", arguments: { command: "node test.mjs" } }]),
				mockAssistant([{ type: "text", text: "Built dist and verified." }], "stop"),
			],
		},
		{
			id: "node-train-2-math-add",
			stack: "node",
			split: "train",
			title: "Fix add() operator in math.mjs",
			prompt: "Fix the bug in math.mjs and verify with node math.test.mjs.",
			verifyCmd: "node math.test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "t2", type: "module" }));
				await fs.writeFile(path.join(dir, "math.mjs"), "export function add(a, b) { return a - b; }\n");
				await fs.writeFile(
					path.join(dir, "math.test.mjs"),
					'import assert from "node:assert/strict"; import { add } from "./math.mjs"; assert.strictEqual(add(3, 4), 7);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node math.test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node math.test.mjs" } }]),
				mockAssistant([
					{ type: "toolCall", id: "2", name: "edit", arguments: { path: "math.mjs", oldText: "a - b", newText: "a + b" } },
				]),
				mockAssistant([{ type: "text", text: "Fixed add." }], "stop"),
			],
		},
		{
			id: "node-train-3-export-missing",
			stack: "node",
			split: "train",
			title: "Missing export in util.mjs",
			prompt: "Fix the missing export in util.mjs so test.mjs passes.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "t3", type: "module" }));
				await fs.writeFile(path.join(dir, "util.mjs"), "function greet(n) { return `hi ${n}`; }\n");
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { greet } from "./util.mjs"; assert.strictEqual(greet("pi"), "hi pi");\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }]),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "util.mjs", oldText: "function greet", newText: "export function greet" },
					},
				]),
				mockAssistant([{ type: "text", text: "Added export." }], "stop"),
			],
		},
		{
			id: "node-train-4-off-by-one",
			stack: "node",
			split: "train",
			title: "Off-by-one slice in paginate.mjs",
			prompt: "Fix paginate.mjs so page slicing returns exact page size.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "t4", type: "module" }));
				await fs.writeFile(
					path.join(dir, "paginate.mjs"),
					"export function page(arr, size) { return arr.slice(0, size - 1); }\n",
				);
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { page } from "./paginate.mjs"; assert.deepStrictEqual(page([1,2,3], 2), [1,2]);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }]),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "paginate.mjs", oldText: "size - 1", newText: "size" },
					},
				]),
				mockAssistant([{ type: "text", text: "Fixed slice." }], "stop"),
			],
		},
	];

	const pythonTrain: LocalTaskSpec[] = [
		{
			id: "py-train-1-calc",
			stack: "python",
			split: "train",
			title: "Fix multiply operator in calc.py",
			prompt: "Fix the bug in calc.py and verify with python3 test_calc.py.",
			verifyCmd: "python3 test_calc.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "calc.py"), "def mul(a, b):\n    return a + b\n");
				await fs.writeFile(path.join(dir, "test_calc.py"), "from calc import mul\nassert mul(3, 4) == 12\n");
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_calc.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_calc.py" } }]),
				mockAssistant([
					{ type: "toolCall", id: "2", name: "edit", arguments: { path: "calc.py", oldText: "a + b", newText: "a * b" } },
				]),
				mockAssistant([{ type: "text", text: "Fixed mul." }], "stop"),
			],
		},
		{
			id: "py-train-2-mutable-default",
			stack: "python",
			split: "train",
			title: "Fix mutable default list in bag.py",
			prompt: "Fix mutable default argument in bag.py and verify tests.",
			verifyCmd: "python3 test_bag.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(
					path.join(dir, "bag.py"),
					"def append_item(x, items=[]):\n    items.append(x)\n    return items\n",
				);
				await fs.writeFile(
					path.join(dir, "test_bag.py"),
					"from bag import append_item\nassert append_item(1) == [1]\nassert append_item(2) == [2]\n",
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_bag.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_bag.py" } }]),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: {
							path: "bag.py",
							oldText: "def append_item(x, items=[]):",
							newText: "def append_item(x, items=None):\n    if items is None:\n        items = []",
						},
					},
				]),
				mockAssistant([{ type: "text", text: "Fixed mutable default." }], "stop"),
			],
		},
		{
			id: "py-train-3-key-error",
			stack: "python",
			split: "train",
			title: "Handle missing key in cfg.py",
			prompt: "Fix KeyError in cfg.py using .get with default 'prod'.",
			verifyCmd: "python3 test_cfg.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "cfg.py"), "def get_env(d):\n    return d['env']\n");
				await fs.writeFile(path.join(dir, "test_cfg.py"), "from cfg import get_env\nassert get_env({}) == 'prod'\n");
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_cfg.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_cfg.py" } }]),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "cfg.py", oldText: "d['env']", newText: "d.get('env', 'prod')" },
					},
				]),
				mockAssistant([{ type: "text", text: "Fixed KeyError." }], "stop"),
			],
		},
		{
			id: "py-train-4-slice",
			stack: "python",
			split: "train",
			title: "Fix reverse string in text.py",
			prompt: "Fix reverse() in text.py and verify with test_text.py.",
			verifyCmd: "python3 test_text.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "text.py"), "def reverse(s):\n    return s\n");
				await fs.writeFile(path.join(dir, "test_text.py"), "from text import reverse\nassert reverse('abc') == 'cba'\n");
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_text.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_text.py" } }]),
				mockAssistant([
					{ type: "toolCall", id: "2", name: "edit", arguments: { path: "text.py", oldText: "return s", newText: "return s[::-1]" } },
				]),
				mockAssistant([{ type: "text", text: "Fixed reverse." }], "stop"),
			],
		},
	];

	const nodeTest: LocalTaskSpec[] = [
		{
			id: "node-test-1-dist-trap",
			stack: "node",
			split: "test",
			title: "Build dist artifact before running test.mjs",
			prompt: "Fix the dist build issue and verify test.mjs passes.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(
					path.join(dir, "package.json"),
					JSON.stringify({ name: "nt1", type: "module", scripts: { build: "mkdir -p dist && cp app.mjs dist/app.mjs" } }),
				);
				await fs.writeFile(path.join(dir, "tsconfig.json"), "{}");
				await fs.writeFile(path.join(dir, "app.mjs"), "export const status = 'ready';\n");
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { status } from "./dist/app.mjs"; assert.strictEqual(status, "ready");\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: (mode) => {
				if (mode === "full" || mode === "transfer") {
					return [
						mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "npm run build && node test.mjs" } }], "toolUse", 150, 35),
						mockAssistant([{ type: "text", text: "Built and verified." }], "stop", 140, 25),
					];
				}
				return [
					mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }], "toolUse", 220, 45),
					mockAssistant([{ type: "toolCall", id: "2", name: "bash", arguments: { command: "node test.mjs" } }], "toolUse", 260, 45),
					mockAssistant([{ type: "toolCall", id: "3", name: "bash", arguments: { command: "node test.mjs" } }], "toolUse", 300, 45),
					mockAssistant([{ type: "text", text: "Cannot find module." }], "stop", 200, 30),
					// Guards/Compaction recover if verificationGate catches premature exit; baseline stops here and fails!
					mockAssistant([{ type: "toolCall", id: "4", name: "bash", arguments: { command: "npm run build" } }], "toolUse", 240, 40),
					mockAssistant([{ type: "text", text: "Fixed." }], "stop", 180, 25),
				];
			},
		},
		{
			id: "node-test-2-sub-bug",
			stack: "node",
			split: "test",
			title: "Fix sub() in calc.mjs with premature exit trap",
			prompt: "Fix sub(a, b) in calc.mjs and verify with node calc.test.mjs.",
			verifyCmd: "node calc.test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "nt2", type: "module" }));
				await fs.writeFile(path.join(dir, "calc.mjs"), "export function sub(a, b) { return a + b; }\n");
				await fs.writeFile(
					path.join(dir, "calc.test.mjs"),
					'import assert from "node:assert/strict"; import { sub } from "./calc.mjs"; assert.strictEqual(sub(9, 4), 5);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node calc.test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: (mode) => {
				if (mode === "baseline") {
					return [
						mockAssistant([{ type: "toolCall", id: "1", name: "read", arguments: { path: "calc.mjs" } }], "toolUse", 220, 40),
						mockAssistant([{ type: "text", text: "Done." }], "stop", 200, 25),
					];
				}
				return [
					mockAssistant([{ type: "toolCall", id: "1", name: "read", arguments: { path: "calc.mjs" } }], "toolUse", 180, 40),
					mockAssistant([{ type: "text", text: "Done." }], "stop", 170, 25),
					mockAssistant([
						{ type: "toolCall", id: "2", name: "edit", arguments: { path: "calc.mjs", oldText: "a + b", newText: "a - b" } },
					], "toolUse", 190, 40),
					mockAssistant([{ type: "text", text: "Fixed sub." }], "stop", 160, 25),
				];
			},
		},
		{
			id: "node-test-3-json-safe",
			stack: "node",
			split: "test",
			title: "Handle invalid JSON in parser.mjs",
			prompt: "Fix parseSafe in parser.mjs to return null on invalid JSON.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "nt3", type: "module" }));
				await fs.writeFile(path.join(dir, "parser.mjs"), "export function parseSafe(s) { return JSON.parse(s); }\n");
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { parseSafe } from "./parser.mjs"; assert.strictEqual(parseSafe("{"), null);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }], "toolUse", 200, 40),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: {
							path: "parser.mjs",
							oldText: "return JSON.parse(s);",
							newText: "try { return JSON.parse(s); } catch { return null; }",
						},
					},
				], "toolUse", 210, 45),
				mockAssistant([{ type: "text", text: "Fixed parseSafe." }], "stop", 170, 25),
			],
		},
		{
			id: "node-test-4-async-sum",
			stack: "node",
			split: "test",
			title: "Missing await in async helper",
			prompt: "Fix missing await in sum.mjs and verify with node test.mjs.",
			verifyCmd: "node test.mjs",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "nt4", type: "module" }));
				await fs.writeFile(
					path.join(dir, "sum.mjs"),
					"async function getVal() { return 10; }\nexport async function doubleVal() { return getVal() * 2; }\n",
				);
				await fs.writeFile(
					path.join(dir, "test.mjs"),
					'import assert from "node:assert/strict"; import { doubleVal } from "./sum.mjs"; assert.strictEqual(await doubleVal(), 20);\n',
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("node test.mjs", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "node test.mjs" } }], "toolUse", 190, 40),
				mockAssistant([
					{ type: "toolCall", id: "2", name: "edit", arguments: { path: "sum.mjs", oldText: "getVal() * 2", newText: "(await getVal()) * 2" } },
				], "toolUse", 200, 40),
				mockAssistant([{ type: "text", text: "Added await." }], "stop", 160, 25),
			],
		},
	];

	const pythonTest: LocalTaskSpec[] = [
		{
			id: "py-test-1-divide-zero",
			stack: "python",
			split: "test",
			title: "Guard division by zero in safe_div.py",
			prompt: "Fix safe_div(a, b) in safe_div.py to return 0 when b == 0.",
			verifyCmd: "python3 test_div.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "safe_div.py"), "def safe_div(a, b):\n    return a / b\n");
				await fs.writeFile(path.join(dir, "test_div.py"), "from safe_div import safe_div\nassert safe_div(5, 0) == 0\n");
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_div.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: (mode) => {
				if (mode === "baseline") {
					return [
						mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_div.py" } }], "toolUse", 220, 40),
						mockAssistant([{ type: "text", text: "Looks fine." }], "stop", 200, 25),
					];
				}
				return [
					mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_div.py" } }], "toolUse", 180, 40),
					mockAssistant([{ type: "text", text: "Looks fine." }], "stop", 170, 25),
					mockAssistant([
						{
							type: "toolCall",
							id: "2",
							name: "edit",
							arguments: { path: "safe_div.py", oldText: "return a / b", newText: "return 0 if b == 0 else a / b" },
						},
					], "toolUse", 190, 40),
					mockAssistant([{ type: "text", text: "Fixed safe_div." }], "stop", 160, 25),
				];
			},
		},
		{
			id: "py-test-2-sort-key",
			stack: "python",
			split: "test",
			title: "Fix case-insensitive sort in names.py",
			prompt: "Fix sort_names() in names.py to sort case-insensitively.",
			verifyCmd: "python3 test_names.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "names.py"), "def sort_names(xs):\n    return sorted(xs)\n");
				await fs.writeFile(
					path.join(dir, "test_names.py"),
					"from names import sort_names\nassert sort_names(['bob', 'Alice']) == ['Alice', 'bob']\n",
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_names.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_names.py" } }], "toolUse", 180, 40),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "names.py", oldText: "sorted(xs)", newText: "sorted(xs, key=str.lower)" },
					},
				], "toolUse", 190, 40),
				mockAssistant([{ type: "text", text: "Fixed sort." }], "stop", 160, 25),
			],
		},
		{
			id: "py-test-3-clamp",
			stack: "python",
			split: "test",
			title: "Fix clamp upper bound in math_util.py",
			prompt: "Fix clamp(v, lo, hi) in math_util.py.",
			verifyCmd: "python3 test_math_util.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "math_util.py"), "def clamp(v, lo, hi):\n    return max(lo, v)\n");
				await fs.writeFile(
					path.join(dir, "test_math_util.py"),
					"from math_util import clamp\nassert clamp(15, 0, 10) == 10\n",
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_math_util.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_math_util.py" } }], "toolUse", 180, 40),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "math_util.py", oldText: "max(lo, v)", newText: "min(hi, max(lo, v))" },
					},
				], "toolUse", 190, 40),
				mockAssistant([{ type: "text", text: "Fixed clamp." }], "stop", 160, 25),
			],
		},
		{
			id: "py-test-4-dedup",
			stack: "python",
			split: "test",
			title: "Preserve order in dedup.py",
			prompt: "Fix dedup(xs) in dedup.py to remove duplicates while preserving order.",
			verifyCmd: "python3 test_dedup.py",
			setup: async (dir) => {
				await fs.writeFile(path.join(dir, "requirements.txt"), "");
				await fs.writeFile(path.join(dir, "dedup.py"), "def dedup(xs):\n    return list(set(xs))\n");
				await fs.writeFile(
					path.join(dir, "test_dedup.py"),
					"from dedup import dedup\nassert dedup([3, 1, 3, 2, 1]) == [3, 1, 2]\n",
				);
			},
			checkPassed: async (dir) => {
				try {
					await execAsync("python3 test_dedup.py", { cwd: dir });
					return true;
				} catch {
					return false;
				}
			},
			scriptedForMode: () => [
				mockAssistant([{ type: "toolCall", id: "1", name: "bash", arguments: { command: "python3 test_dedup.py" } }], "toolUse", 180, 40),
				mockAssistant([
					{
						type: "toolCall",
						id: "2",
						name: "edit",
						arguments: { path: "dedup.py", oldText: "list(set(xs))", newText: "list(dict.fromkeys(xs))" },
					},
				], "toolUse", 190, 40),
				mockAssistant([{ type: "text", text: "Fixed dedup." }], "stop", 160, 25),
			],
		},
	];

	return [...nodeTrain, ...pythonTrain, ...nodeTest, ...pythonTest];
}

async function runLocalTask(
	task: LocalTaskSpec,
	options: {
		mode: "baseline" | "guards+compaction" | "full" | "transfer";
		configLabel: string;
		memoRootDir: string;
		freezeMemory: boolean;
		retrieverStackOverride?: string[];
		provider: ProviderName;
		modelId: string;
		apiKey?: string;
		rpm: number;
		mocked: boolean;
		maxTurns?: number;
	},
): Promise<TaskRunResult> {
	const start = Date.now();
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), `pi-bench-${options.mode}-${task.id}-`));

	try {
		await task.setup(dir);
		await initGitRepo(dir);

		const harnessMode: HarnessMode =
			options.mode === "baseline"
				? "baseline"
				: options.mode === "guards+compaction"
					? "compaction"
					: "full";

		const compactorMockStreamFn: StreamFn | undefined = options.mocked
			? createMockStreamFn([
					mockAssistant(
						[
							{
								type: "text",
								text: JSON.stringify({
									goalAndConstraints: [task.prompt],
									modifiedFiles: [],
									verifiedCommands: [],
									ruledOutHypotheses: [],
									activeBlockers: [],
								}),
							},
						],
						"stop",
						40,
						20,
					),
				])
			: undefined;

		const harness = createHarness({
			mode: harnessMode,
			provider: options.mocked ? "mock" : options.provider,
			model: options.modelId,
			sandbox: "local",
			rootDir: dir,
			memoRootDir: options.memoRootDir,
			freezeMemory: options.freezeMemory,
			repoStack: options.retrieverStackOverride ?? [task.stack],
			contextBudget: 32_000,
			verifyCmd: task.verifyCmd,
			rpm: options.rpm,
			maxTurns: options.maxTurns ?? 10,
			maxVerificationRetries: 2,
			apiKey: options.apiKey,
			streamFn: options.mocked ? createMockStreamFn(task.scriptedForMode(options.mode)) : undefined,
			compactorStreamFn: compactorMockStreamFn,
			saveSession: false,
			systemPrompt: "You are a minimal coding agent. Use read, edit, write, and bash to solve tasks.",
		});

		const runResult = await harness.run(task.prompt);
		for (const msg of runResult.messages) {
			if (msg.role === "assistant" && msg.stopReason === "error" && msg.errorMessage) {
				console.error(`[${task.id} | ${options.configLabel}] LLM Error:`, msg.errorMessage);
			}
		}

		const checksOk = await task.checkPassed(dir);
		const passed =
			runResult.outcome !== "failure" &&
			runResult.totalTokens > 0 &&
			checksOk;

		return {
			taskId: task.id,
			stack: task.stack,
			config: options.configLabel,
			passed,
			turns: runResult.turns,
			inputTokens: runResult.inputTokens,
			outputTokens: runResult.outputTokens,
			totalTokens: runResult.totalTokens,
			loopBlocks: runResult.loopBlocks,
			verificationRetries: runResult.verificationRetries,
			rulesApplied: runResult.rulesInjected,
			durationMs: Date.now() - start,
		};
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

function summarizeResults(
	configuration: string,
	protocol: string,
	results: TaskRunResult[],
	baselineAvgInputTokens?: number,
): ConfigSummaryRow {
	const n = Math.max(1, results.length);
	const passed = results.filter((r) => r.passed).length;
	const avgTurns = Number((results.reduce((s, r) => s + r.turns, 0) / n).toFixed(2));
	const avgInputTokens = Math.round(results.reduce((s, r) => s + r.inputTokens, 0) / n);
	const tokenReductionPct =
		baselineAvgInputTokens && baselineAvgInputTokens > 0
			? Number((((baselineAvgInputTokens - avgInputTokens) / baselineAvgInputTokens) * 100).toFixed(1))
			: 0;

	return {
		configuration,
		protocol,
		passAt1Pct: Number(((passed / n) * 100).toFixed(1)),
		avgTurns,
		avgInputTokens,
		tokenReductionPct,
		loopBlocks: results.reduce((s, r) => s + r.loopBlocks, 0),
		verificationRetries: results.reduce((s, r) => s + r.verificationRetries, 0),
		rulesApplied: results.reduce((s, r) => s + r.rulesApplied, 0),
	};
}

export async function isHarborAvailable(): Promise<{ ok: boolean; reason?: string }> {
	try {
		await execAsync("command -v harbor");
	} catch {
		return {
			ok: false,
			reason: "harbor CLI not found. Install with `pip install harbor` and ensure Docker Desktop is running.",
		};
	}
	try {
		await execAsync("docker info >/dev/null 2>&1");
	} catch {
		return {
			ok: false,
			reason: "Docker daemon is not running. Start Docker Desktop (`open -a Docker`) before running Harbor benchmarks.",
		};
	}
	return { ok: true };
}

async function assertLiveProviderReady(provider: ProviderName, mocked: boolean): Promise<void> {
	if (mocked) return;
	const adapter = getProvider(provider);
	if (adapter.requiresApiKey) {
		if (!adapter.getApiKey()) {
			throw new Error(
				`Refusing to fall back to mock: API key is not set for live "${provider}" run. ` +
					"Set the provider API key, pass --provider ollama, or pass --mock explicitly.",
			);
		}
		return;
	}
	if (adapter.name === "ollama") {
		const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, "");
		try {
			const res = await fetch(`${baseUrl}/models`);
			if (!res.ok) {
				throw new Error(`HTTP ${res.status} ${res.statusText}`);
			}
		} catch (err) {
			throw new Error(
				`Refusing to fall back to mock: Ollama is not reachable at ${baseUrl} (${err instanceof Error ? err.message : String(err)}). ` +
					"Start Ollama (`ollama serve`) or pass --mock explicitly.",
			);
		}
	}
}

export async function runBenchmarkSuite(options: {
	suite: BenchmarkSuite;
	rpm: number;
	nConcurrent: number;
	provider?: ProviderName;
	model: string;
	mocked: boolean;
	limit?: number;
	maxTurns?: number;
	smoke?: boolean;
	checkpoint?: CheckpointStore;
	onCheckpointSave?: (cp: CheckpointStore) => Promise<void>;
}): Promise<SuiteReport> {
	const provider: ProviderName = options.provider ?? "google";
	await assertLiveProviderReady(provider, options.mocked);

	const artifactsDir = path.resolve("eval/artifacts");
	await fs.mkdir(artifactsDir, { recursive: true });

	if (options.suite !== "local") {
		const harborCheck = await isHarborAvailable();
		if (!harborCheck.ok) {
			console.warn(`[${options.suite}] Skipping Harbor run: ${harborCheck.reason}`);
			return {
				suite: options.suite,
				status: "skipped",
				skipReason: harborCheck.reason,
				mocked: options.mocked,
				rpm: options.rpm,
				model: options.model,
				trainTasks: options.suite === "terminal-bench" ? 10 : 5,
				testTasks: 10,
				distilledRulesCount: 0,
				rows: [],
				taskResults: [],
			};
		}

		// Harbor CLI invocation when Docker & harbor are both available
		const datasetArg = options.suite === "terminal-bench" ? "terminal-bench@2.0" : "swebench-lite";
		await execAsync(
			`harbor run -d ${datasetArg} -a adapters.harbor.pi_memo_agent:PiMemoAgent --n-concurrent ${options.nConcurrent}`,
			{
				env: {
					...process.env,
					GEMINI_RPM: String(options.rpm),
					PI_MEMO_PROVIDER: provider,
					PI_MEMO_MODEL: options.model,
				},
			},
		);
		return {
			suite: options.suite,
			status: "completed",
			mocked: false,
			rpm: options.rpm,
			model: options.model,
			trainTasks: options.suite === "terminal-bench" ? 10 : 5,
			testTasks: 10,
			distilledRulesCount: 0,
			rows: [],
			taskResults: [],
		};
	}

	const allTasks = buildLocalTasks();
	const rawTrain = allTasks.filter((t) => t.split === "train");
	const rawTest = allTasks.filter((t) => t.split === "test");
	const effectiveLimit = options.smoke ? (options.limit ?? 1) : options.limit;
	const trainTasks = effectiveLimit ? rawTrain.slice(0, effectiveLimit) : rawTrain;
	const testTasks = effectiveLimit ? rawTest.slice(0, effectiveLimit) : rawTest;

	const sharedMemoDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-memo-shared-"));
	const cp = options.checkpoint ?? { completed: {}, distilled: {} };

	try {
		const saveCp = async () => {
			if (options.onCheckpointSave) await options.onCheckpointSave(cp);
		};

		// Phase A: D_train sequential accumulation
		const trainResults: TaskRunResult[] = [];
		for (const task of trainTasks) {
			const key = `${options.suite}:D_train:${task.id}`;
			if (cp.completed[key]) {
				trainResults.push(cp.completed[key]);
				continue;
			}
			console.log(`[D_train] Running ${task.id}...`);
			const res = await runLocalTask(task, {
				mode: "full",
				configLabel: "D_train (Experience Accumulation)",
				memoRootDir: sharedMemoDir,
				freezeMemory: false,
				provider,
				modelId: options.model,
				apiKey: process.env.GEMINI_API_KEY,
				rpm: options.rpm,
				mocked: options.mocked,
				maxTurns: options.maxTurns ?? (options.smoke ? 5 : 10),
			});
			console.log(
				`[D_train] ${task.id} -> ${res.passed ? "PASS" : "FAIL"} (turns=${res.turns}, tokens=${res.totalTokens}, ${(res.durationMs / 1000).toFixed(1)}s)`,
			);
			cp.completed[key] = res;
			trainResults.push(res);
			await saveCp();
		}

		// Phase B: Distill rules from D_train episodes
		const distillerReply = JSON.stringify({
			diagnosis: "Compiled dist artifacts or missing build step causes module resolution errors on node test runs.",
			prescription: "Run `npm run build` before executing `node test.mjs` when dist/ artifacts are imported.",
			triggerKeywords: ["dist", "build", "module"],
			confidence: 0.92,
		});
		const rateLimiter = getDefaultRateLimiter();
		rateLimiter.setMaxRequestsPerMinute(options.rpm);
		const distillerProvider = getProvider(provider);
		const distillerStreamFn: StreamFn = options.mocked
			? createMockStreamFn([mockAssistant([{ type: "text", text: distillerReply }], "stop", 90, 45)])
			: distillerProvider.streamFn;

		const rules = await distillRulesFromEpisodes({
			rootDir: sharedMemoDir,
			fastModel: { provider: options.mocked ? "mock" : provider, id: options.model },
			apiKey: distillerProvider.getApiKey(),
			streamFn: distillerStreamFn,
			minOccurrences: 1,
		});

		const rulesPath = path.join(sharedMemoDir, ".pi-memo", "rules.md");
		let rulesMd = "# Pi-Memo Learned Rules\n\nNo distilled rules yet.\n";
		try {
			rulesMd = await fs.readFile(rulesPath, "utf-8");
		} catch {
			// keep fallback
		}
		await fs.writeFile(path.join(artifactsDir, "distilled-rules.md"), rulesMd, "utf-8");

		// Phase C: D_test Held-Out Comparison (frozen G_t)
		const allTestConfigs: Array<{
			label: EvalConfigName;
			protocol: string;
			mode: "baseline" | "guards+compaction" | "full" | "transfer";
		}> = [
			{ label: "Baseline", protocol: "D_test (no guards/memory)", mode: "baseline" },
			{ label: "Guards + Compaction", protocol: "D_test (guards + 2-stage compaction)", mode: "guards+compaction" },
			{ label: "Pi-Memo Full (In-Domain)", protocol: "D_test (frozen G_t from D_train)", mode: "full" },
			{
				label: "Pi-Memo Cross-Stack Transfer",
				protocol: "D_test (cross-stack G_t transfer)",
				mode: "transfer",
			},
		];
		const testConfigs = options.smoke
			? allTestConfigs.filter((c) => c.label === "Baseline" || c.label === "Pi-Memo Full (In-Domain)")
			: allTestConfigs;

		const allTestResults: TaskRunResult[] = [];
		const rows: ConfigSummaryRow[] = [];
		let baselineInputAvg: number | undefined;

		for (const cfg of testConfigs) {
			const cfgResults: TaskRunResult[] = [];
			for (const task of testTasks) {
				const key = `${options.suite}:${cfg.label}:${task.id}`;
				if (cp.completed[key]) {
					cfgResults.push(cp.completed[key]);
					continue;
				}
				const oppositeStack = task.stack === "node" ? ["python"] : ["node"];
				console.log(`[${cfg.label}] Running ${task.id}...`);
				const res = await runLocalTask(task, {
					mode: cfg.mode,
					configLabel: cfg.label,
					memoRootDir: sharedMemoDir,
					freezeMemory: true,
					retrieverStackOverride: cfg.mode === "transfer" ? oppositeStack : [task.stack],
					provider,
					modelId: options.model,
					apiKey: process.env.GEMINI_API_KEY,
					rpm: options.rpm,
					mocked: options.mocked,
					maxTurns: options.maxTurns ?? (options.smoke ? 5 : 10),
				});
				console.log(
					`[${cfg.label}] ${task.id} -> ${res.passed ? "PASS" : "FAIL"} (turns=${res.turns}, tokens=${res.totalTokens}, ${(res.durationMs / 1000).toFixed(1)}s)`,
				);
				cp.completed[key] = res;
				cfgResults.push(res);
				await saveCp();
			}
			allTestResults.push(...cfgResults);
			const row = summarizeResults(cfg.label, cfg.protocol, cfgResults, baselineInputAvg);
			if (cfg.label === "Baseline") {
				baselineInputAvg = row.avgInputTokens;
			}
			rows.push(row);
		}

		const report: SuiteReport = {
			suite: options.suite,
			status: "completed",
			mocked: options.mocked,
			rpm: options.rpm,
			model: options.model,
			trainTasks: trainTasks.length,
			testTasks: testTasks.length,
			distilledRulesCount: rules.length,
			rows,
			taskResults: [...trainResults, ...allTestResults],
		};

		await fs.writeFile(path.join(artifactsDir, "benchmark-results.json"), JSON.stringify(report, null, 2), "utf-8");
		return report;
	} finally {
		await fs.rm(sharedMemoDir, { recursive: true, force: true });
	}
}

export function formatBenchmarkTable(rows: ConfigSummaryRow[]): string {
	const header =
		"| Configuration | Protocol | Pass@1 (%) | Avg Turns | Avg Input Tokens | Loop Blocks | Verification Retries | Rules Applied |\n" +
		"| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |";
	const body = rows
		.map(
			(r) =>
				`| ${r.configuration} | ${r.protocol} | ${r.passAt1Pct}% | ${r.avgTurns} | ${r.avgInputTokens} | ${r.loopBlocks} | ${r.verificationRetries} | ${r.rulesApplied} |`,
		)
		.join("\n");
	return `${header}\n${body}`;
}

async function cliMain() {
	const argv = process.argv.slice(2);
	let suite: BenchmarkSuite = "local";
	let rpm = Number(process.env.GEMINI_RPM) || 13;
	let nConcurrent = 1;
	let provider: ProviderName = "google";
	let model = "gemini-flash-latest";
	let mocked = false;
	let limit: number | undefined;
	let maxTurns: number | undefined;
	let smoke = false;

	for (let i = 0; i < argv.length; i++) {
		const t = argv[i];
		if (t === "--suite") suite = (argv[++i] as BenchmarkSuite) ?? suite;
		else if (t === "--rpm") rpm = Number(argv[++i] ?? rpm) || 13;
		else if (t === "--n-concurrent") nConcurrent = Number(argv[++i] ?? nConcurrent) || 1;
		else if (t === "--provider") {
			const val = argv[++i] ?? "";
			getProvider(val); // validate against registry
			provider = val.trim().toLowerCase();
		}
		else if (t === "--model") model = argv[++i] ?? model;
		else if (t === "--limit") limit = Number(argv[++i]) || undefined;
		else if (t === "--max-turns") maxTurns = Number(argv[++i]) || undefined;
		else if (t === "--smoke") smoke = true;
		else if (t === "--mock") mocked = true;
	}

	const report = await runBenchmarkSuite({ suite, rpm, nConcurrent, provider, model, mocked, limit, maxTurns, smoke });
	if (report.status === "skipped") {
		console.log(`Suite ${report.suite} skipped: ${report.skipReason}`);
		return;
	}
	console.log(`\n=== ${report.suite} (${report.mocked ? "mocked" : `live ${provider}`} | RPM=${report.rpm}) ===`);
	console.log(formatBenchmarkTable(report.rows));
}

if (import.meta.url === `file://${process.argv[1]}`) {
	cliMain().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
