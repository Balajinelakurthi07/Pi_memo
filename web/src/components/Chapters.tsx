import { useEffect, useRef, useState } from "react";
import { Lock, Unlock, ShieldCheck, FileCode2, Check, GitBranch } from "lucide-react";
import trace from "../data/replay.json";
import { Command } from "./Install";
export const repo = "https://github.com/Balajinelakurthi07/Pi_memo";
const artifacts = repo + "/blob/main/eval/artifacts/";
const lessons = [
  [
    "The stale build trap",
    "Marked tests load compiled JavaScript. Without a reminder, the agent edits Renderer.ts on turn 10 and retests before rebuilding. The test still fails.",
    "Turn 11 · failed retest",
  ],
  [
    "Three repairs, one rule",
    "Three earlier repairs shared a command. Pi-Memo drafts a reminder to rebuild before testing. A developer reviews the advice before reuse.",
    "R-01 · npm run build:esbuild",
  ],
  [
    "A reminder on turn one",
    "The saved build script matched the new checkout. With the rule, the agent rebuilt on turn 10 and passed the test on turn 11. The other agent rebuilt on turn 15.",
    "Turn 18 · compare totals",
  ],
];
const format = (n: number) => n.toLocaleString("en-US");
function shortTool(tool: string, failed: boolean) {
  const label = tool.startsWith("node --test")
    ? "Run regression test"
    : tool.startsWith("npm run test:")
      ? "Run unit suite"
      : tool.replace(/ 2>.*| \| head.*/, "");
  return label + (failed ? " · failed" : tool.startsWith("node --test") ? " · passed" : "");
}
function TerminalRun({ assisted, turn }: { assisted: boolean; turn: number }) {
  const data = assisted ? trace.withRule : trace.without;
  const count = Math.min(data.length, turn),
    done = count === data.length;
  const used = data.slice(0, count).reduce((v, r) => v + r.tokens, 0);
  const lines = data.slice(0, count).flatMap((r, i) =>
    r.tools.map(({ tool, failed }) => ({
      num: i + 1,
      tool,
      failed,
    })),
  );
  return (
    <div className="lane">
      <div className="between">
        <strong>{assisted ? "With R-01" : "No rules"}</strong>
        <span className={done ? "good" : ""}>{done ? "✓ PASS" : "T" + count}</span>
      </div>
      <b>
        {format(used)} <span>tokens</span>
      </b>
      <div className="meter">
        <div style={{ width: (used / 91847) * 100 + "%" }} />
      </div>
      <div className="log" key={count}>
        <span>{assisted ? "T01  R-01 matched and supplied" : "T01  No rules supplied"}</span>
        {lines.slice(-4).map(({ tool, num, failed }, i) => (
          <div
            key={i}
            className={
              failed
                ? "coral"
                : tool.includes("npm run build") || tool.includes("node --test")
                  ? "good"
                  : ""
            }
          >
            <span>T{String(num).padStart(2, "0")}</span>
            <code title={tool}>{shortTool(tool, failed)}</code>
          </div>
        ))}
        {done && <strong>✓ Both checks passed · {count} turns</strong>}
      </div>
    </div>
  );
}
export function TokenRace() {
  const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [turn, setTurn] = useState(reduced ? 18 : 1);
  const [active, setActive] = useState(0);
  const [inView, setInView] = useState(true);
  const holdUntilRef = useRef(0);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !inView) return;
    const delay = turn === 18 ? 3800 : 820;
    const timer = setTimeout(() => {
      if (Date.now() < holdUntilRef.current) return;
      setTurn((n) => {
        const next = n >= 18 ? 1 : n + 1;
        setActive(next <= 5 ? 0 : next <= 11 ? 1 : 2);
        return next;
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [turn, inView, reduced]);

  useEffect(() => {
    if (reduced || !inView) return;
    const id = setInterval(() => {
      if (holdUntilRef.current && Date.now() >= holdUntilRef.current) {
        holdUntilRef.current = 0;
        setTurn((n) => (n >= 18 ? 1 : n + 1));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [inView, reduced]);

  function seek(n: number) {
    holdUntilRef.current = Date.now() + 6000;
    setTurn(n);
    setActive(n <= 5 ? 0 : n <= 11 ? 1 : 2);
  }
  function select(i: number) {
    setActive(i);
    seek([11, 1, 18][i]);
  }
  return (
    <section ref={sectionRef} className="wrap chapter" id="memory">
      <small>Chapter 01 &nbsp; / &nbsp; The token race</small>
      <h2>One bug. Two paths to a passing fix.</h2>
      <p>
        Marked added a newline to empty code blocks. Two sessions run continuously on the same source
        snapshot—watch when each agent rebuilds.
      </p>
      <div className="race" id="transfer">
        <div className="lessons">
          {lessons.map(([title, body, tag], i) => (
            <button
              key={title}
              onClick={() => {
                select(i);
              }}
              aria-pressed={active === i}
            >
              <strong>
                <span>0{i + 1}</span>
                {title}
              </strong>
              <p>{body}</p>
              {i === 1 && <code>c06a55b · 98ebb9f · 78d948c</code>}
              <b>{tag}</b>
            </button>
          ))}
        </div>
        <div className="stickyStage">
          <div className="forest racePanel">
            <div className="toolbar">
              <code>
                <i /> markedjs/marked · 23b1706
              </code>
              <a href={artifacts + "marked-empty-code-block.json"}>Run data ↗</a>
            </div>
            <div className="lanes">
              <TerminalRun assisted={false} turn={turn} />
              <TerminalRun assisted turn={turn} />
            </div>
            <div className="controls">
              <input
                type="range"
                aria-label="Jump to turn"
                min="1"
                max="18"
                value={turn}
                onChange={(e) => seek(+e.target.value)}
              />
              <div className="ticks">
                {Array.from({ length: 18 }, (_, i) => (
                  <button
                    key={i}
                    onClick={() => seek(i + 1)}
                    aria-label={"Turn " + (i + 1)}
                    aria-current={turn === i + 1 ? "step" : undefined}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
              <div className="between">
                <span className="liveNote">Auto-cycling trace</span>
                <code>Turn {turn} / 18</code>
              </div>
            </div>
          </div>
          <div className="totals">
            <strong>41,130 fewer tokens · 44.8%</strong>
            <span>One passing pair · 18 vs. 13 turns</span>
          </div>
          <details>
            <summary>Training used 510,223 tokens · See study limits</summary>
            <p>
              Training used 510,223 tokens. At the same saving, 13 tasks would recover training alone.
              Distillation and retries are excluded. Net savings remain unknown.
            </p>
            <p>
              The baseline used compaction mode and the assisted run used full mode. Neither compacted. A{" "}
              <a href={artifacts + "marked-empty-code-block-repeat.json"}>repeat</a> lacked a passing
              baseline. This example cannot establish typical savings or isolate the rule’s effect.
            </p>
            <a href={repo + "/blob/main/eval/real-repos/results.md"}>Rebuild both patches ↗</a>
          </details>
        </div>
      </div>
    </section>
  );
}

export function Fingerprint() {
  const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [edit, setEdit] = useState(false);
  const holdUntilRef = useRef(0);
  const sha = edit ? "b1f5d17a700b9f1db9d55bb124b3d40fe40db66fc63148fda2e9050de86df6a9" : trace.script;

  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => {
      if (Date.now() < holdUntilRef.current) return;
      setEdit((e) => !e);
    }, 4500);
    return () => clearInterval(id);
  }, [reduced]);

  return (
    <section className="wrap chapter split" id="lock">
      <div>
        <small>Chapter 02 &nbsp; / &nbsp; Fingerprint check</small>
        <h2>What if the build script changes?</h2>
        <p>
          R-01 depends on a command in <code>package.json</code>. Pi-Memo checks the script fingerprint
          and the syntax tree of its configuration file before reusing the rule.
        </p>
        <p>Toggle the simulated edit below at any time. Your repository stays untouched.</p>
        <a href={repo + "/blob/main/src/memory/script-check.ts"}>Inspect the check ↗</a>
      </div>
      <div className={"paper lock " + (edit ? "stale" : "")}>
        <div className="between">
          <strong>Marked · R-01</strong>
          <button
            role="switch"
            aria-checked={edit}
            onClick={() => {
              holdUntilRef.current = Date.now() + 9000;
              setEdit((e) => !e);
            }}
          >
            Simulate package.json edit <span />
          </button>
        </div>
        <div className="codeblock">
          <code>"build:esbuild": "node esbuild.config.js{edit && <mark> --minify</mark>}"</code>
        </div>
        <div className="hashes">
          <strong key={sha}>
            {edit ? <Unlock /> : <Lock />}
            {edit ? "Script mismatch" : "Fingerprints match"}
          </strong>
          <code>Saved script &nbsp; {trace.script.slice(0, 16)}…</code>
          <code className="current">Current &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; {sha.slice(0, 16)}…</code>
          <code>Config AST &nbsp;&nbsp; {trace.ast.slice(0, 20)}…</code>
        </div>
        <div className="decision" role="status">
          <span>{edit ? "Withhold R-01 until review." : "Supply R-01 on the first turn."}</span>
          <b className="stamp" key={String(edit)}>
            {edit ? "Stale · withheld" : "Matched · turn 1"}
          </b>
        </div>
      </div>
    </section>
  );
}
const reports = [
  {
    name: "ZJU-PL/pyflow",
    sha: "0128cfd98dccabf86b82d37e0ca956e1ed8852ba",
    line: 28,
    checked: 11,
    missing: 1,
    before: ["pytest -q tests/api/test_query_api_regressions.py", "pytest tests/cli"],
    prefix: "pytest ",
    path: "tests/ifds",
    suffix: " tests/cli/test_dataflow.py",
    after: ["pytest tests/frontend tests/modules", "pytest tests/optimization"],
    options: ["tests/analysis/ifds", "tests/checker/ifds", "src/pyflow/analysis/ifds"],
  },
  {
    name: "replicate/cog",
    sha: "ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2",
    line: 317,
    checked: 37,
    missing: 4,
    before: ["pkg/config/config.go", "pkg/config/config_schema_v1.0.json"],
    prefix: "",
    path: "python/cog/base_predictor.py",
    suffix: " - Predictor interface",
    after: ["crates/Cargo.toml", "crates/README.md"],
    options: ["python/cog/predictor.py"],
  },
];
export function Audit() {
  const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [tab, set] = useState(0),
    [choice, choose] = useState(-1),
    [pass, rerun] = useState(0);
  const holdUntilRef = useRef(0);

  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => {
      if (Date.now() < holdUntilRef.current) return;
      set((t) => (t + 1) % reports.length);
      choose(-1);
      rerun((n) => n + 1);
    }, 6200);
    return () => clearInterval(id);
  }, [reduced]);

  const r = reports[tab],
    candidate = r.options[choice];
  return (
    <section id="audit" className="chapter wrap">
      <small>Chapter 03 &nbsp; / &nbsp; Instruction audit</small>
      <h2>Catch stale instructions before your agent follows them.</h2>
      <p>
        Check paths in AGENTS.md, CLAUDE.md or README.md against Git. Explore two saved reports from the
        standalone CLI. No model key required.
      </p>
      <div className="choices" role="group" aria-label="Repository">
        {reports.map((item, i) => (
          <button
            key={i}
            aria-pressed={i === tab}
            onClick={() => {
              holdUntilRef.current = Date.now() + 9000;
              set(i);
              choose(-1);
              rerun((n) => n + 1);
            }}
          >
            {item.name} <span>{item.missing} missing</span>
          </button>
        ))}
      </div>
      <div className="forest audit">
        <div className="toolbar">
          <a href={"https://github.com/" + r.name + "/blob/" + r.sha + "/AGENTS.md#L" + r.line}>
            <FileCode2 /> AGENTS.md · {r.sha.slice(0, 7)} ↗
          </a>
          <span className="liveTag">Review · exit 1</span>
        </div>
        <div className="doc" key={pass}>
          <div className="scan" />
          {[...r.before, "", ...r.after].map((v, i) => (
            <code key={i}>
              <span>{r.line - 2 + i}</span>
              <span>
                {i !== 2 ? (
                  v
                ) : (
                  <>
                    {r.prefix}
                    <del>{r.path}</del>
                    {r.suffix}
                  </>
                )}
              </span>
            </code>
          ))}
          <b className="stamp">Review · exit 1</b>
        </div>
        <div className="options">
          <div className="between">
            <strong>Preview a candidate</strong>
            <span>
              <ShieldCheck /> No automatic edits
            </span>
          </div>
          <div className="links">
            {r.options.map((opt, i) => (
              <button
                key={opt}
                aria-pressed={i === choice}
                onClick={() => {
                  holdUntilRef.current = Date.now() + 9000;
                  choose(i === choice ? -1 : i);
                }}
              >
                {opt}
              </button>
            ))}
          </div>
          <div className="preview" aria-live="polite">
            {candidate ? (
              <code key={candidate}>
                + {r.prefix}
                <mark>{candidate}</mark>
                {r.suffix}
              </code>
            ) : (
              <span>
                {r.checked} references checked. Showing{" "}
                {r.missing > 1 ? "one of four findings" : "the missing path"} at line {r.line}.
              </span>
            )}
          </div>
        </div>
        <Command text="gh pi-memo --dir . --instructions AGENTS.md --paths --json" />
      </div>
      <div className="under">
        <span>
          Excerpts shortened for clarity. Check suggestions manually. Symbols and generated files can
          also trigger warnings.
        </span>
        <a href={artifacts + (tab ? "cog" : "pyflow") + "-paths.json"}>Full report ↗</a>
      </div>
    </section>
  );
}
export function Boundaries() {
  return (
    <>
      <div className="wide">
        <small>Chapter 04 &nbsp; / &nbsp; Precision gating</small>
        <h2>When should the agent stay silent?</h2>
        <p>
          Learning and retrieval are separate decisions. These public runs recorded no injections. That
          alone cannot prove a rule was correctly rejected.
        </p>
      </div>
      <article className="paper">
        <small>01 / uuidjs/uuid</small>
        <h3>A different task</h3>
        <p>
          The learned advice covered v1 and v7 timestamps. The new task concerned v35. The rule never
          reached the prompt.
        </p>
        <div className="gate">
          <code>R-01 · v1/v7</code>
          <span>
            <GitBranch /> Task check
          </span>
          <code>v35</code>
        </div>
        <div className="under">
          <b>0 injected</b>
          <a href={artifacts + "uuid-transfer.json"}>Trace ↗</a>
        </div>
      </article>
      <article className="paper">
        <small>02 / ajv-formats</small>
        <h3>Two passing repairs</h3>
        <p>
          Both training runs rebuilt the project. The distiller found no rule to save. A recurring
          pattern needs evidence from at least two episodes.
        </p>
        <div className="gate">
          {["bf9ab12", "3f7dac1"].map((id) => (
            <code key={id}>
              <Check />
              {id}
            </code>
          ))}
        </div>
        <div className="under">
          <b>0 rules distilled</b>
          <a href={artifacts + "ajv-formats-transfer.json"}>Trace ↗</a>
        </div>
      </article>
      <article className="paper wide guardsWide">
        <div className="between">
          <div>
            <small>03 / Runtime guards</small>
            <h3>What the harness checks</h3>
          </div>
          <a href={repo + "#architecture"}>Explore the architecture ↗</a>
        </div>
        <div className="guardsGrid">
          {[
            ["pipefail", "Surface failed pipeline stages when running Bash."],
            [".git check", "Block Git commands in snapshots without Git history."],
            [
              "protectTests",
              "Optionally block direct edits and writes under test/ and tests/. Shell access still needs isolation.",
            ],
            ["429 backoff", "Retry rate-limited provider requests after a delay."],
          ].map(([name, desc]) => (
            <div className="guardItem" key={name}>
              <ShieldCheck />
              <div>
                <b>{name}</b>
                <p>{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </article>
    </>
  );
}
