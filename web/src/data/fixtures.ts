export type TraceEventKind =
  | "turn_start"
  | "rule_injected"
  | "tool_call"
  | "tool_result"
  | "compaction"
  | "loop_block"
  | "assistant_text"
  | "note";

export interface TraceEvent {
  id: string;
  turn: number;
  kind: TraceEventKind;
  title: string;
  detail?: string;
  toolName?: string;
  isError?: boolean;
  durationMs?: number;
  output?: string;
  tokensBefore?: number;
  tokensAfter?: number;
  ruleIds?: string[];
}

export interface SessionFixture {
 verification?:"verified"|"unverified"|"failed";
  id: string;
  title: string;
  prompt: string;
  provider: string;
  model: string;
  mode: "baseline" | "guards" | "compaction" | "full";
  sandbox: "local" | "docker" | "unknown";
  outcome: "SUCCESS" | "PASS" | "FAIL" | "MAX_TURNS";
  turns: number;
  totalTokens: number;
  compactions: number;
  loopBlocks: number;
  rulesApplied: number;
  timestamp: string;
  events: TraceEvent[];
}

export interface DistilledRuleItem {
  id: string;
  confidence: number;
  stack: string[];
  triggers: string[];
  diagnosis: string;
  prescription: string;
  sources: string[];
}

export const SESSION_FIXTURES: SessionFixture[] = [
  {
    id: "0723f4e0",
    title: "marshmallow-1343",
    prompt: "Fix @validates regression when None is passed to Schema.load() in marshmallow",
    provider: "google",
    model: "gemini-3.5-flash-lite",
    mode: "full",
    sandbox: "docker",
    outcome: "PASS",
    turns: 69,
    totalTokens: 48210,
    compactions: 4,
    loopBlocks: 0,
    rulesApplied: 1,
    timestamp: "2m ago",
    events: [
      {
        id: "m-1",
        turn: 1,
        kind: "rule_injected",
        title: "[Rules @ T1] R-02",
        detail: "Run pytest via .venv/bin/pytest in isolated Python workspaces.",
        ruleIds: ["R-02"],
      },
      {
        id: "m-2",
        turn: 1,
        kind: "tool_call",
        toolName: "bash",
        title: '[T1] -> bash ".venv/bin/pytest"',
      },
      {
        id: "m-3",
        turn: 1,
        kind: "tool_result",
        toolName: "bash",
        isError: true,
        durationMs: 2300,
        title: "<- bash [ERR] (2.3s)",
        output: `Exit code: 1
... [truncated 11420 chars] ...
FAILED tests/test_decorators.py::TestValidates::test_validates_none_value
E   TypeError: 'NoneType' object is not subscriptable
src/marshmallow/schema.py:864: in _invoke_field_validators`,
      },
      {
        id: "m-4",
        turn: 12,
        kind: "note",
        title: "... [Turns 2-26: paginating src/marshmallow/schema.py:780-950 without thrash blocks] ...",
      },
      {
        id: "m-5",
        turn: 27,
        kind: "compaction",
        title: "[T27] Compaction S1: 24,040 -> 11,246 tokens (-53%)",
        detail: "[Elided stale reads of src/marshmallow/schema.py — saved 12,794 tokens]",
        tokensBefore: 24040,
        tokensAfter: 11246,
      },
      {
        id: "m-6",
        turn: 42,
        kind: "tool_call",
        toolName: "edit",
        title: "[T42] -> edit src/marshmallow/schema.py",
      },
      {
        id: "m-7",
        turn: 42,
        kind: "tool_result",
        toolName: "edit",
        isError: false,
        durationMs: 112,
        title: "<- edit [OK] (112ms) — Applied None input guard on line 864",
        output: "Successfully edited src/marshmallow/schema.py",
      },
      {
        id: "m-8",
        turn: 68,
        kind: "tool_call",
        toolName: "bash",
        title: '[T68] -> bash ".venv/bin/pytest"',
      },
      {
        id: "m-9",
        turn: 68,
        kind: "tool_result",
        toolName: "bash",
        isError: false,
        durationMs: 1400,
        title: "<- bash [OK] (1.4s) — 780/780 PASSED",
        output: "Exit code: 0\n780 passed in 1.41s",
      },
      {
        id: "m-10",
        turn: 69,
        kind: "assistant_text",
        title: "[T69] Task completed successfully. VerificationGate passed (780/780).",
      },
    ],
  },
  {
    id: "a91c2b10",
    title: "vercel/ms (sci-not)",
    prompt: "Add scientific notation support to ms() string parsing and add unit tests",
    provider: "ollama",
    model: "qwen3.5:9b",
    mode: "full",
    sandbox: "local",
    outcome: "PASS",
    turns: 8,
    totalTokens: 7420,
    compactions: 0,
    loopBlocks: 0,
    rulesApplied: 1,
    timestamp: "18m ago",
    events: [
      {
        id: "v-1",
        turn: 1,
        kind: "rule_injected",
        title: "[Rules @ T1] R-01",
        detail: "Run npm run build before executing node tests that import dist/.",
        ruleIds: ["R-01"],
      },
      {
        id: "v-2",
        turn: 1,
        kind: "tool_call",
        toolName: "read",
        title: "[T1] -> read src/index.ts:1-160",
      },
      {
        id: "v-3",
        turn: 1,
        kind: "tool_result",
        toolName: "read",
        isError: false,
        durationMs: 18,
        title: "<- read [OK] (18ms)",
        output: "1 | const s = 1000;\n...\n42 | const match = /^(-?(?:\\d+)?\\.?\\d+) *(milliseconds?|msecs?|ms|...)?$/i.exec(str);",
      },
      {
        id: "v-4",
        turn: 4,
        kind: "tool_call",
        toolName: "edit",
        title: "[T4] -> edit src/index.ts",
      },
      {
        id: "v-5",
        turn: 4,
        kind: "tool_result",
        toolName: "edit",
        isError: false,
        durationMs: 24,
        title: "<- edit [OK] (24ms) — Updated regex to accept optional scientific exponent",
        output: "Successfully edited src/index.ts",
      },
      {
        id: "v-6",
        turn: 7,
        kind: "tool_call",
        toolName: "bash",
        title: '[T7] -> bash "npm test"',
      },
      {
        id: "v-7",
        turn: 7,
        kind: "tool_result",
        toolName: "bash",
        isError: false,
        durationMs: 640,
        title: "<- bash [OK] (640ms) — All ms() scientific notation tests pass",
        output: "Exit code: 0\n48 passing (612ms)",
      },
      {
        id: "v-8",
        turn: 8,
        kind: "assistant_text",
        title: "[T8] Implemented scientific notation parsing and verified test suite.",
      },
    ],
  },
  {
    id: "c48e1102",
    title: "Loop Block + Compaction",
    prompt: "Fix divide-by-zero edge case in calculator.py and prevent redundant inspection loops",
    provider: "google",
    model: "gemini-3.5-flash-lite",
    mode: "full",
    sandbox: "local",
    outcome: "PASS",
    turns: 9,
    totalTokens: 6180,
    compactions: 1,
    loopBlocks: 1,
    rulesApplied: 2,
    timestamp: "1h ago",
    events: [
      {
        id: "l-1",
        turn: 1,
        kind: "rule_injected",
        title: "[Rules @ T1] R-02, R-03",
        detail: "Injected Python pytest & ZeroDivisionError guard rules.",
        ruleIds: ["R-02", "R-03"],
      },
      {
        id: "l-2",
        turn: 3,
        kind: "tool_call",
        toolName: "bash",
        title: "[T3] -> bash \"sed -n '1,40p' calculator.py\"",
      },
      {
        id: "l-3",
        turn: 4,
        kind: "loop_block",
        title: "[Loop Block @ T4] Redundant overlapping read on calculator.py",
        detail:
          "Loop detected: you have already read calculator.py multiple times without editing. State the root cause and apply your edit.",
      },
      {
        id: "l-4",
        turn: 5,
        kind: "compaction",
        title: "[T5] Compaction S1: 14,820 -> 9,410 tokens (-36%)",
        detail: "[Elided 2 stale reads of calculator.py — protected last 4 turns]",
        tokensBefore: 14820,
        tokensAfter: 9410,
      },
      {
        id: "l-5",
        turn: 6,
        kind: "tool_call",
        toolName: "edit",
        title: "[T6] -> edit calculator.py",
      },
      {
        id: "l-6",
        turn: 6,
        kind: "tool_result",
        toolName: "edit",
        isError: false,
        durationMs: 14,
        title: "<- edit [OK] (14ms) — Added b == 0 guard",
        output: "Successfully edited calculator.py",
      },
      {
        id: "l-7",
        turn: 8,
        kind: "tool_call",
        toolName: "bash",
        title: '[T8] -> bash "pytest -q"',
      },
      {
        id: "l-8",
        turn: 8,
        kind: "tool_result",
        toolName: "bash",
        isError: false,
        durationMs: 410,
        title: "<- bash [OK] (410ms) — 12/12 PASSED",
        output: "Exit code: 0\n12 passed in 0.39s",
      },
      {
        id: "l-9",
        turn: 9,
        kind: "assistant_text",
        title: "[T9] Fixed ZeroDivisionError and verified all tests.",
      },
    ],
  },
];

export const SAMPLE_RULES: DistilledRuleItem[] = [
  {
    id: "R-01",
    confidence: 0.92,
    stack: ["node", "typescript"],
    triggers: ["dist", "build", "ERR_MODULE_NOT_FOUND"],
    diagnosis: "Compiled dist/ artifacts or missing build step causes module resolution errors on node test runs.",
    prescription: "Run `npm run build` before executing `node` tests when `dist/` artifacts are imported.",
    sources: ["ep_1795896987473_1", "ep_1795896987595_2"],
  },
  {
    id: "R-02",
    confidence: 0.94,
    stack: ["python"],
    triggers: ["pytest", "ModuleNotFoundError", ".venv"],
    diagnosis: "Running bare `pytest` picks up the global interpreter instead of the repository virtualenv.",
    prescription: "Prefer `.venv/bin/pytest` or `python -m pytest` when `.venv/` exists in the workspace.",
    sources: ["ep_1796161671040_3", "ep_1796161802112_4"],
  },
  {
    id: "R-03",
    confidence: 0.88,
    stack: ["python"],
    triggers: ["ZeroDivisionError", "divide", "NoneType"],
    diagnosis: "Unchecked divisor or None inputs propagate into arithmetic/subscript paths.",
    prescription: "Guard `None` and zero inputs explicitly at function entry before performing arithmetic or indexing.",
    sources: ["ep_1795985313028_5", "ep_1795985936613_6"],
  },
];

export const REAL_WORLD_BENCHMARKS = [
  {
    repo: "marshmallow-1343",
    task: "@validates None input regression",
    provider: "gemini-3.5-flash-lite",
    outcome: "PASS",
    notes: "Clean checkout, 780/780 pytest passing, 0 loop blocks, 4 compactions",
  },
  {
    repo: "vercel/ms",
    task: "Scientific notation feature + tests",
    provider: "qwen3.5:9b / Gemini",
    outcome: "PASS",
    notes: "Implemented parsing + unit tests in 8 turns",
  },
];

export const LOCAL_ABLATION_ROWS = [
  { config: "Baseline", passAt1: "100.0%", avgTurns: "8.88", avgTokens: "6,059", rulesApplied: "0" },
  { config: "Guards + Compaction", passAt1: "87.5%", avgTurns: "8.88", avgTokens: "6,366", rulesApplied: "0" },
  { config: "Pi-Memo Full (In-Domain)", passAt1: "87.5%", avgTurns: "9.00", avgTokens: "6,421", rulesApplied: "11" },
  { config: "Pi-Memo Cross-Stack Transfer", passAt1: "100.0%", avgTurns: "9.25", avgTokens: "7,269", rulesApplied: "12" },
];
