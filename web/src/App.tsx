import { useState } from "react";
import { ArrowDown, FileSearch, History, ArrowUpRight, Check, Copy, Terminal } from "lucide-react";
import { Studio } from "./components/Studio";

const project = "https://github.com/Balajinelakurthi07/Pi_memo";
const source = project + "/blob/main/";
const evidence = source + "eval/artifacts/";
const steps = [
  [
    "Capture the failure",
    "Local commands use bash -o pipefail -c so a failed step stays visible. Docker uses Bash when available and falls back to sh. EpisodeRecorder stores evidence on disk.",
  ],
  [
    "Learn a repeatable fix",
    "PatternDistiller clusters failures across distinct episodes (minOccurrences: 2). It filters read-only prescriptions and incomplete quoting. Review drafts before promoting them to .pi-memo/rules.md.",
  ],
  [
    "Check the repository",
    "Pi-Memo compares recorded file fingerprints, including syntax trees where supported, and the package.json scriptSnapshot. A missing or changed dependency can withhold the rule.",
  ],
  [
    "Use the rule",
    "RuleRetriever can inject a matching build rule on turn one or respond to an error later. The session records rule checks and injections. Feedback can retire harmful advice.",
  ],
];
const audits = [
  [
    "ZJU-PL/pyflow",
    "0128cfd98dccabf86b82d37e0ca956e1ed8852ba",
    "28",
    "tests/ifds",
    "tests/analysis/ifds",
    "tests/checker/ifds",
    "src/pyflow/analysis/ifds",
  ],
  [
    "replicate/cog",
    "ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2",
    "317",
    "python/cog/base_predictor.py",
    "python/cog/predictor.py",
  ],
];

function Command({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="command">
      <code>{text}</code>
      <button
        aria-label={"Copy " + text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus("Copied");
          } catch {
            setStatus("Select text to copy");
          }
          setTimeout(() => setStatus(""), 2500);
        }}
      >
        {status || <Copy size={17} />}
      </button>
    </div>
  );
}

function Comparison() {
  const [turns, setTurns] = useState(false);
  return (
    <figure className="card">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <strong>markedjs/marked</strong>
        <div className="switch">
          {["Tokens", "Turns"].map((name, i) => (
            <button key={name} aria-pressed={turns === !!i} onClick={() => setTurns(!!i)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="metric">{turns ? "5 fewer turns" : "44.8% fewer tokens"}</div>
      <p>One passing pair · Empty code blocks · 23b1706</p>
      {["Without rules", "With R-01"].map((name, i) => (
        <div className="bar" key={name}>
          <div className="flex justify-between">
            <span>{name}</span>
            <b>{(turns ? [18, 13] : ["91,847", "50,717"])[i]}</b>
          </div>
          <div className="track">
            <div
              style={{
                width: i ? (turns ? "72.22%" : "55.22%") : "100%",
                background: i ? "#226347" : "#9ba89e",
              }}
            />
          </div>
        </div>
      ))}
      <figcaption>
        Task usage only. Training cost 510,223 tokens. <a href="#cost">See the calculation ↓</a>
      </figcaption>
    </figure>
  );
}

export default function App() {
  if (location.hash.startsWith("#studio=")) return <Studio />;
  return (
    <div className="release">
      <header>
        <div className="wrap flex items-center justify-between">
          <a className="brand" href="#top">
            <Terminal size={20} /> Pi-Memo
          </a>
          <nav className="hidden sm:flex gap-7">
            <a href="#memory">Learn rules</a>
            <a href="#transfer">Evidence</a>
            <a href="#audit">Audit instructions</a>
          </nav>
          <a href={project}>
            GitHub <ArrowUpRight size={15} />
          </a>
        </div>
      </header>
      <main id="top">
        <div className="hero-sage-gradient">
          <div className="wrap hero">
            <small>Pi-Memo for coding agents</small>
            <h1>
              Learn from fixes. <span>Catch stale rules.</span>
            </h1>
            <p>
              Use the coding harness to turn repeated fixes into reusable rules. Audit the instructions
              you already have with GitHub CLI or Claude Code.
            </p>
            <div className="grid2 workflows">
              <article className="card">
                <small>
                  <History size={18} /> Coding harness
                </small>
                <h2>Teach the next session</h2>
                <p>
                  Pi-Memo drafts a rule from repeated recoveries. You approve it. The agent checks the
                  repository before reusing it on a different task.
                </p>
                <div className="example">
                  <strong>Marked · Rule applied on turn 1</strong>
                  <code>npm run build:esbuild</code>
                </div>
                <a className="cta" href="#memory">
                  See how rules are learned <ArrowDown size={16} />
                </a>
              </article>
              <article className="card">
                <small>
                  <FileSearch size={18} /> GitHub CLI · Claude Code plugin
                </small>
                <h2>Audit existing instructions</h2>
                <p>
                  Keep your current agent. Flag missing paths in AGENTS.md or CLAUDE.md and check saved
                  Pi-Memo rules for changed files and scripts.
                </p>
                <div className="example">
                  <strong>Pyflow · AGENTS.md line 28 · Suggested fix</strong>
                  <code>
                    <span className="missing">tests/ifds</span> → tests/analysis/ifds
                  </code>
                </div>
                <a className="cta" href="#audit">
                  Run an instruction audit <ArrowDown size={16} />
                </a>
              </article>
            </div>
          </div>
        </div>
        <section className="wrap" id="memory">
          <small>01 / Coding harness</small>
          <h2>How a fix becomes a reusable rule</h2>
          <div className="steps">
            {steps.map(([name, body], i) => (
              <article key={name}>
                <span>0{i + 1}</span>
                <h3>{name}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
          <details>
            <summary>Execution guards and providers</summary>
            <p>
              LoopDetector caps repeated edits without a pass and blocks Git commands up front when .git
              is absent. Optional protectTests blocks direct edit and write calls under test/ and tests/.
              Shell commands still need isolation. The openai-compat adapter supports an RPM RateLimiter
              and 429 backoff. A Google adapter is also available.
            </p>
          </details>
          <div className="flex flex-wrap gap-6">
            <a href={project + "#run-the-memory-harness"}>Run the harness ↗</a>
            <a href="#transfer">Compare the Marked runs ↓</a>
            <a href={project + "#architecture"}>Explore the architecture ↗</a>
          </div>
        </section>
        <section className="wrap" id="transfer">
          <small>01 / Harness evidence</small>
          <h2>One build step across different fixes</h2>
          <div className="grid2">
            <div>
              <h3>Marked tests read the compiled bundle.</h3>
              <p>
                Editing TypeScript alone can leave tests running old code. Three passing tasks produced
                R-01. On a separate{" "}
                <a href="https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c">
                  empty code block bug
                </a>
                , the saved script matched and Pi-Memo supplied the rebuild command before the first
                model response.
              </p>
              <div className="receipt">
                <code>R-01 · matched · turn 1</code>
                <br />
                <code>$ npm run build:esbuild</code>
              </div>
              <p>
                Both patches passed the regression and hidden checks. Both agents eventually ran the
                build. The assisted run used 13 turns and 50,717 tokens versus 18 turns and 91,847
                tokens.
              </p>
            </div>
            <Comparison />
          </div>
          <div id="cost" className="mt-8">
            <h3>What did the rule cost?</h3>
            <p>
              The difference was 41,130 tokens. At that same saving each time, recovering 510,223
              training tokens would take 13 tasks. Distillation and retries are excluded. Total payback
              remains unknown.
            </p>
            <p>
              This comparison used compaction versus full mode. A repeat with both arms in full mode
              lacked a passing baseline. One pair cannot establish typical savings or isolate the rule’s
              effect.
            </p>
            <a href={evidence + "marked-empty-code-block.json"}>Read per-turn usage and patches ↗</a>
          </div>
          <details>
            <summary>Precision gating across five other repositories</summary>
            <p>
              ajv-formats, uuid, acorn, yaml and minimatch recorded zero assisted injections. The traces
              alone cannot distinguish a correct rejection from a missed opportunity.{" "}
              <a href={source + "eval/real-repos/results.md"}>Review the evidence</a>
            </p>
          </details>
        </section>
        <section className="wrap" id="audit">
          <small>02 / Instruction audit</small>
          <h2>Catch stale paths before the next run.</h2>
          <p>
            Check AGENTS.md against a Git commit. Exit code 1 flags missing paths for review. Suggestions
            are candidates and never edit the file.
          </p>
          <div className="grid2 my-8">
            {audits.map(([repo, sha, line, path, ...options]) => (
              <article className="card" key={repo}>
                <h3>{repo}</h3>
                <a href={"https://github.com/" + repo + "/blob/" + sha + "/AGENTS.md#L" + line}>
                  AGENTS.md · line {line} ↗
                </a>
                <p className="missing">
                  Missing · <code>{path}</code>
                </p>
                {options.map((option) => (
                  <code className="flex gap-2 items-center" key={option}>
                    <Check size={15} />
                    {option}
                  </code>
                ))}
              </article>
            ))}
          </div>
          <h3>GitHub CLI · Check paths in committed instructions</h3>
          <Command text="gh pi-memo --dir . --instructions AGENTS.md --paths --json" />
          <h3>GitHub CLI · Check existing Pi-Memo rules</h3>
          <Command text="gh pi-memo --dir . --rules rules.yaml --json" />
          <p>
            Use Pi-Memo YAML or rules.md to check recorded paths and fingerprints against your working
            tree. Auditing a file leaves it unchanged and does not add it to agent memory.
          </p>
          <h3>Claude Code plugin · Run the CLI from chat</h3>
          <Command text="/pi-memo:audit-rules AGENTS.md" />
          <p>
            Prefer a local folder? The unpacked Chrome extension checks Markdown using the same path
            matcher. It sees the working folder, including untracked files.
          </p>
          <div className="flex gap-6 flex-wrap">
            <a href={project + "#walkthrough"}>Install the tools ↗</a>
            <a href={evidence + "rule-file-audit.json"}>Rule evidence ↗</a>
            <a href={source + "eval/real-repos/results.md"}>CLI traces ↗</a>
          </div>
        </section>
      </main>
      <footer className="wrap flex justify-between">
        <strong>Pi-Memo</strong>
        <a href="#top">Back to top ↑</a>
      </footer>
    </div>
  );
}
