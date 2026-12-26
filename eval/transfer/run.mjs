import { createHarness } from "../../dist/core/harness.js";
import { consolidate } from "../../dist/studio.js";
import { renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";
import { resolve, join } from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const lab = resolve(process.argv[2] || "dist/transfer");
const main = join(lab, "shop");
fs.mkdirSync(main, { recursive: true });
const put = (path, text) => fs.writeFileSync(path, text);
const get = (path) => fs.readFileSync(path, "utf8");
const config = { model: "qwen3.5:9b", provider: "ollama" };
const modules = {
  payments: [
    "charge(price, count, units)",
    "round(price * count / units)",
    "Calculate a prorated charge in cents for count out of units.",
  ],
  buy: [
    "discount(subtotal, percent)",
    "round(subtotal * percent / 100)",
    "Calculate a percentage discount in cents.",
  ],
  refunds: [
    "refund(paid, returned, ordered)",
    "round(paid * returned / ordered)",
    "Return the integer cents owed for returned items out of ordered items.",
  ],
  rewards: [
    "credit(spend, points)",
    "0",
    "Implement a new integer credit in cents equal to spend times points divided by 1000.",
  ],
};
function add(name) {
  const [signature, expr] = modules[name];
  put(
    join(main, name + ".py"),
    "from money import allocate\n\ndef " +
      signature +
      ":\n    return " +
      expr +
      "\n",
  );
}
const resume = process.argv[3] === "resume";
const results = resume ? JSON.parse(get(join(lab, "results.json"))) : [];
async function run(dir, name, id, training = false) {
  const file = name + ".py",
    source = get(join(dir, file));
  const check = () => {
    const result = spawnSync(
      "python3",
      [
        "-B",
        "check.py",
        ...Object.keys(modules).filter((n) =>
          fs.existsSync(join(dir, n + ".py")),
        ),
      ],
      { cwd: dir, encoding: "utf8", timeout: 3000 },
    );
    return {
      exitCode: result.status ?? 1,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };
  const before = check();
  const executor = {
    rootDir: dir,
    kind: "local",
    dispose: async () => {},
    async readFile(p) {
      if (![file, "money.py"].includes(p))
        throw Error("Read the target file or money.py");
      return get(join(dir, p));
    },
    async writeFile(p, data) {
      if (
        p !== file ||
        !data.startsWith(source.split("return ")[0] + "return ") ||
        data.trim().split("\n").length !== 4 ||
        data.length > 350
      )
        throw Error("Change only return expression");
      put(join(dir, file), data);
    },
    async exec() {
      return check();
    },
  };
  const prompt =
    (training
      ? "Run check first to reproduce, then read "
      : "Start by reading ") +
    file +
    ". " +
    modules[name][2] +
    " Keep the signature and imports. Change only the return expression using edit. Follow project conventions. Run check to verify, retry on failure and finish briefly.";
  const events = [];
  const r = await createHarness({
    ...config,
    rootDir: dir,
    mode: "full",
    maxTurns: 9,
    checksOnly: true,
    verifyCmd: "test",
    executor,
    onEvent: (e) => {
      if (["tool_call", "rule_injected", "tool_result"].includes(e.type)) {
        events.push(e);
        console.log(id, e.type, e.toolName || e.ruleIds, e.isError ?? "");
      }
    },
  }).run(prompt, AbortSignal.timeout(180000));
  const row = {
    id,
    prompt,
    before,
    after: check(),
    source,
    patch: get(join(dir, file)),
    tokens: r.totalTokens,
    events,
    verification: r.verification,
  };
  results.push(row);
  put(join(lab, "results.json"), JSON.stringify(results, null, 2));
  console.log(id, row.tokens, row.verification, row.patch);
  if (row.after.exitCode !== 0 && training) throw Error("Learning task failed");
}
if (!resume) {
  if (fs.existsSync(join(main, "money.py")))
    throw Error("Use a fresh study directory");
  put(
    join(main, "money.py"),
    'def allocate(numerator, denominator):\n    """Round nonnegative rational cents half up without floats."""\n    return (2 * numerator + denominator) // (2 * denominator)\n',
  );
  put(join(main, "requirements.txt"), "");
  fs.copyFileSync("eval/transfer/check.py", join(main, "check.py"));
  for (const name of ["payments", "buy"]) {
    add(name);
    await run(main, name, name, true);
  }
}
const drafts = await consolidate({ ...config, rootDir: main });
console.log(drafts);
if (!drafts.length) throw Error("Review training episodes");
const rule = {
  ...drafts[0],
  paths: ["payments.py", "buy.py", "refunds.py", "rewards.py"],
  diagnosis:
    "Python round uses ties-to-even. This shop rounds nonnegative half cents up.",
  prescription:
    "For fractional cents use money.allocate(numerator, denominator) with integer inputs. Keep the existing allocate import.",
};
put(join(main, ".pi-memo/rules.md"), renderRulesMarkdown([rule]));
for (const name of ["refunds", "rewards"]) {
  add(name);
  const baseline = join(lab, name + "-baseline");
  fs.mkdirSync(baseline);
  for (const file of fs
    .readdirSync(main)
    .filter((f) => f.endsWith(".py") || f === "requirements.txt")) {
    fs.copyFileSync(join(main, file), join(baseline, file));
  }
  const original = get(join(main, "payments.py"));
  const control = () => run(baseline, name, name + "-off");
  if (name === "refunds") await control();
  await run(main, name, name + "-on");
  if (name === "rewards") await control();
  if (original !== get(join(main, "payments.py")))
    throw Error("Payment fix changed");
}
