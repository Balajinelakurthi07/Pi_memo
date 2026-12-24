import { Workflow } from "./Workflow";
import { PathStudy } from "./PathStudy";
import { FieldReport } from "./FieldReport";
import { Study } from "./Study";
import { Drift, HistoryGrid } from "./Drift";
import { Recall } from "./Recall";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, BookOpen, Check, Copy, Cpu, Layers, ShieldCheck, Terminal } from "lucide-react";
import { LOCAL_ABLATION_ROWS } from "../data/fixtures";
import { AnimatedArchitectureLoop } from "./AnimatedArchitectureLoop";

interface OverviewViewProps {
  onLaunchPlayground: () => void;
}

const TOC_ITEMS = [
  { id: "paths", label: "A false pass" },
  { id: "benchmarks", label: "Paired experiment" },
  { id: "workflow", label: "File repair" },
  { id: "field", label: "Instruction audit" },
  { id: "audit", label: "Release audit" },
  { id: "recall", label: "Context recall" },
  { id: "summary", label: "Fresh session" },
  { id: "architecture", label: "Architecture Loop" },
  { id: "subsystems", label: "Core Subsystems" },
  { id: "historical", label: "Earlier results" },
  { id: "quickstart", label: "Quick Start" },
  { id: "references", label: "References" },
];

const CLI_SNIPPETS = [
  {
    label: "Install and run the offline demo · Node 22.13+",
    cmd: "npm ci && npm --prefix web ci\nnpm run demo",
  },
  {
    label: "Require passing tests in a trusted Node checkout",
    cmd: 'node dist/cli.js verify --dir /path/to/repo --verify-cmd "node --test --test-reporter=tap" --require-tests',
  },
  {
    label: "Inspect paths in a committed instruction file",
    cmd: "node dist/cli.js audit --dir /path/to/repo --instructions AGENTS.md --paths --base HEAD",
  },
  {
    label: "Inspect npm instructions against a Git revision",
    cmd: "node dist/cli.js audit --dir /path/to/repo --instructions AGENTS.md --base HEAD",
  },

  {
    label: "Private local workspace · trusted checkout only",
    cmd: "npm run build && npm --prefix web run build\nnode dist/cli.js serve --dir /path/to/repo --provider ollama --model qwen3.5:9b --auto-distill",
  },
  {
    label: "Interactive chat · add --id to resume",
    cmd: "node dist/cli.js chat --dir /path/to/repo --provider ollama --model qwen3.5:9b",
  },
  {
    label: "Run (trusted checkout only)",
    cmd: 'node dist/cli.js run --dir /path/to/repo --mode full --provider google --model gemini-flash-latest --sandbox local --prompt "Fix the failing unit test"',
  },
  {
    label: "Run (Docker + Ollama)",
    cmd: 'node dist/cli.js run --dir /path/to/repo --mode full --provider ollama --model qwen3.5:9b --sandbox docker --max-turns 25 --verify-cmd "pytest -q" --prompt "Fix the regression"',
  },
  {
    label: "Distill, Memory & History",
    cmd: "node dist/cli.js distill --dir /path/to/repo --provider ollama --model qwen3.5:9b\nnode dist/cli.js memory --dir /path/to/repo\nnode dist/cli.js history --dir /path/to/repo",
  },
];

export function OverviewView({ onLaunchPlayground }: OverviewViewProps) {
  const [activeSection, setActiveSection] = useState("paths");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: "-90px 0px -50% 0px" },
    );

    for (const item of TOC_ITEMS) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const handleCopy = (text: string, idx: number) => {
    void navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    window.setTimeout(() => setCopiedIdx(null), 1600);
  };

  return (
    <div>
      {/* Hero */}
      <section
        id="hero"
        className="hero-sage-gradient border-b border-[#E2E5DC]/70 pb-14 pt-14 sm:pb-16 sm:pt-20"
      >
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#5A6158]">
              Pi-Memo / Agent memory lab
            </p>
            <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight text-[#1D211D] sm:text-5xl sm:leading-[1.12]">
              When should a coding agent forget a fix?
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-[#465246]">
              Pi-Memo remembers fixes across sessions. Before it reuses one, it checks the scripts and test
              paths behind it. Watch what changed behind TypeScript’s build command.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => document.getElementById("benchmarks")?.scrollIntoView()}
                className="inline-flex items-center gap-2 rounded-full bg-[#1D211D] px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-white transition-colors hover:bg-[#2F5E41]"
              >
                <span>Explore the results</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <a
                href="#paths"
                className="inline-flex items-center gap-2 rounded-full border border-[#1D211D]/25 bg-white/80 px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-[#1D211D] transition-colors hover:border-[#1D211D] hover:bg-white"
              >
                See a false pass
              </a>
            </div>
            <button
              className="mt-5 inline-flex items-center gap-2 text-sm text-[#2F5E41] underline underline-offset-4"
              onClick={onLaunchPlayground}
            >
              Replay a rule change <ArrowRight size={14} />
            </button>
            <button
              className="ml-5 text-sm text-[#2F5E41] underline underline-offset-4"
              onClick={() => {
                const d = document.querySelector<HTMLDialogElement>("#film")!;
                d.showModal();
                void d.querySelector("video")?.play();
              }}
            >
              Watch demo · 49s
            </button>
            <dialog
              id="film"
              onClose={(e) => e.currentTarget.querySelector("video")?.pause()}
              className="w-[94vw] max-w-5xl rounded-2xl bg-[#142a23] text-white backdrop:bg-black/65"
            >
              <div className="flex justify-between items-center px-5 py-3 text-sm">
                <span>How Pi-Memo retires harmful advice</span>
                <form method="dialog">
                  <button className="rounded-full border px-4 py-1">Close</button>
                </form>
              </div>
              <video className="w-full max-h-[75vh]" controls playsInline preload="none" src="/pi-memo.mp4" />
            </dialog>
          </div>
          <Drift />
        </div>
      </section>

      {/* 2-Column Body */}
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_220px]">
          <div className="min-w-0 space-y-14">
            <PathStudy />
            <Study />
            <Workflow />
            <FieldReport />
            <HistoryGrid />
            <section id="recall" className="scroll-mt-24">
              <h2 className="mb-3 text-2xl font-bold tracking-tight">What survives a shorter context?</h2>
              <p className="mb-5 text-sm leading-relaxed">
                A separate Qwen experiment deliberately supplies correct or obsolete advice after trimming a
                log. Compare the command the model chooses in each case.
              </p>
              <Recall />
            </section>
            <section id="summary" className="scroll-mt-24">
              <p className="font-mono text-xs uppercase tracking-widest text-[#2F5E41]">
                Fresh session experiment
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">A fix that outlives the conversation</h2>
              <p className="mt-3 text-sm leading-relaxed text-[#5A6158]">
                Two scripted runs failed on missing invoice snapshots. Both recovered with a real npm script
                and passed a check. We asked Qwen 9B to distill the fix, then tested recall without the
                original chats.
              </p>
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                {[
                  [
                    "01 / Recover",
                    "2 verified runs",
                    "The invoice test failed until npm run amber prepared the snapshots.",
                  ],
                  [
                    "02 / Recall",
                    "npm run amber",
                    "After simulated approval, Qwen selected the stored command in a fresh prompt.",
                  ],
                  [
                    "03 / Recheck",
                    "Rule withheld",
                    "We removed amber from package.json. Qwen guessed a different missing script.",
                  ],
                ].map(([step, title, detail], i) => (
                  <motion.article
                    key={step}
                    initial={{ opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.12 }}
                    className="rounded-xl border border-[#e2e5dc] bg-[#f4f6f0] p-5"
                  >
                    <span className="font-mono text-xs text-[#52654d]">{step}</span>
                    <h3 className="my-3 font-semibold">{title}</h3>
                    <p className="text-sm leading-relaxed text-[#5a6158]">{detail}</p>
                  </motion.article>
                ))}
              </div>
              <p className="mt-4 text-xs leading-relaxed text-[#5a6158]">
                This checks one project convention. A rule can be withheld while the model still makes a
                mistake. Reproduce with <code>node eval/fresh-session.mjs</code>.
              </p>
            </section>

            {/* 2. Animated Architecture Loop */}
            <section id="architecture" className="scroll-mt-24">
              <AnimatedArchitectureLoop />
            </section>

            {/* 3. Core Subsystems */}
            <section id="subsystems" className="scroll-mt-24 space-y-5">
              <div>
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">
                  Modular Subsystems
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#1D211D]">
                  Four layers that keep long-horizon runs reliable
                </h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    icon: ShieldCheck,
                    accent: "#B45309",
                    title: "Deterministic Guards",
                    path: "src/guards/loop-detector.ts · verification-gate.ts",
                    desc: "Range-aware LoopDetector tracks [start, end] slices across read and bash (sed/cat/head/tail) to permit pagination while blocking >=3 overlapping re-reads. VerificationGate catches unexecuted intent stops and runs tests before exit.",
                  },
                  {
                    icon: Layers,
                    accent: "#2F5E41",
                    title: "Two-Stage Compaction",
                    path: "src/compaction/compactor.ts · rule-elision.ts",
                    desc: "Stage-1 deterministic elision is gated behind 60% of contextBudget to preserve cloud prompt-cache prefixes. Stage-2 Zod-validated handoff triggers >80% with a 5-turn cooldown and 4 protected recent turns.",
                  },
                  {
                    icon: BookOpen,
                    accent: "#1D4ED8",
                    title: "Memory and validation",
                    path: "src/memory/episode-store.ts · pattern-distiller.ts",
                    desc: "Recoveries can carry script and JavaScript fingerprints. Before prompt injection the retriever checks direct entry files and nested scripts. Rules remain on disk while withheld.",
                  },
                  {
                    icon: Cpu,
                    accent: "#1D211D",
                    title: "Sandboxes & Providers",
                    path: "src/sandbox/ · src/providers/registry.ts",
                    desc: "The local shell runs with host access. Use a trusted checkout. The Docker executor can disable container networking.",
                  },
                ].map((card, i) => {
                  const Icon = card.icon;
                  return (
                    <motion.div
                      key={card.title}
                      initial={{ opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.25 }}
                      transition={{ duration: 0.35, delay: i * 0.06 }}
                      className="rounded-xl border border-[#E2E5DC] bg-white p-5 transition-colors hover:border-[#C5CBC0]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F4F6F0]"
                          style={{ color: card.accent }}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <h3 className="text-sm font-semibold text-[#1D211D]">{card.title}</h3>
                      </div>
                      <p className="mt-2 font-mono text-[11px] text-[#5A6158]">{card.path}</p>
                      <p className="mt-2 text-xs leading-relaxed text-[#5A6158]">{card.desc}</p>
                    </motion.div>
                  );
                })}
              </div>
            </section>

            {/* 4. Benchmarks */}
            <section id="historical" className="scroll-mt-24 space-y-6">
              <div>
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">
                  Evaluation
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#1D211D]">
                  Earlier eight-task benchmark
                </h2>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E2E5DC]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E2E5DC] bg-[#F4F6F0] font-mono text-[11px] uppercase tracking-wider text-[#5A6158]">
                    <tr>
                      <th className="px-4 py-3">8 train · 8 test (gemini-3.5-flash-lite, RPM=13)</th>
                      <th className="px-4 py-3 text-right">Pass@1</th>
                      <th className="px-4 py-3 text-right">Avg Turns</th>
                      <th className="px-4 py-3 text-right">Avg Input Tokens</th>
                      <th className="px-4 py-3 text-right">Rules</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DC]">
                    {LOCAL_ABLATION_ROWS.map((row) => (
                      <tr key={row.config} className="bg-white">
                        <td className="px-4 py-3 font-medium text-[#1D211D]">{row.config}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#1D211D]">{row.passAt1}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#5A6158]">{row.avgTurns}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#5A6158]">{row.avgTokens}</td>
                        <td className="px-4 py-3 text-right font-mono text-[#1D4ED8]">{row.rulesApplied}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="rounded-lg border border-[#E2E5DC] bg-[#F4F6F0] px-4 py-3 text-xs leading-relaxed text-[#5A6158]">
                Historical results reported by the project. This run was not repeated here. Baseline solved
                all eight tasks. Full mode missed the Python clamp task and averaged 6% more input tokens. No
                configuration recorded a loop block or verification retry. These runs give us little evidence
                about how much those guards help on harder tasks.
              </p>
            </section>

            {/* 5. Quick Start */}
            <section id="quickstart" className="scroll-mt-24 space-y-4">
              <div>
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">
                  CLI Reference
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#1D211D]">Quick Start</h2>
              </div>

              <div className="space-y-3">
                {CLI_SNIPPETS.map((item, idx) => (
                  <div
                    key={item.label}
                    className="overflow-hidden rounded-xl border border-[#E2E5DC] bg-[#F4F6F0]"
                  >
                    <div className="flex items-center justify-between border-b border-[#E2E5DC] px-4 py-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[#5A6158]">
                        <Terminal className="h-3.5 w-3.5" />
                        {item.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.cmd, idx)}
                        className="inline-flex items-center gap-1 rounded border border-[#E2E5DC] bg-white px-2 py-0.5 font-mono text-[10px] text-[#1D211D] hover:border-[#1D211D]"
                      >
                        {copiedIdx === idx ? (
                          <>
                            <Check className="h-3 w-3 text-[#2F5E41]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="overflow-x-auto bg-white px-4 py-3 font-mono text-xs leading-relaxed text-[#1D211D]">
                      {item.cmd}
                    </pre>
                  </div>
                ))}
              </div>
            </section>

            {/* 6. References */}
            <section id="references" className="scroll-mt-24 space-y-3 border-t border-[#E2E5DC] pt-8">
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">References</span>
              <ol className="list-decimal space-y-2 pl-5 text-xs leading-relaxed text-[#5A6158]">
                {[
                  ["2611.09802", "When Instruction Files Go Stale", "The hidden cost of stale test paths"],
                  ["2607.14159", "MemoHarness", "Learning from agent experience"],
                  ["2611.25673", "CompAct-Bench", "Evaluating working-context compaction"],
                  ["2610.04838", "MemTrace", "Repository evidence for coding memory"],
                  ["2610.27524", "MemDev-Bench", "When prior experience can hurt"],
                  ["2611.03930", "Task-conditioned memory utility", "Paired measurement of help and harm"],
                  ["2605.06527", "STALE", "Recognizing and acting on stale knowledge"],
                  ["2602.11988", "Evaluating AGENTS.md", "Costs of repository instructions"],
                ].map(([id, name, detail]) => (
                  <li key={id}>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-semibold"
                      href={"https://arxiv.org/abs/" + id}
                    >
                      {name}
                    </a>{" "}
                    · {detail}
                  </li>
                ))}
              </ol>
            </section>
          </div>

          {/* Right Sticky TOC */}
          <aside className="hidden lg:block">
            <div className="sticky top-24 rounded-xl border border-[#E2E5DC] bg-[#F4F6F0] p-4">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#5A6158]">
                On this page
              </p>
              <ul className="mt-3 space-y-2 border-l border-[#E2E5DC] pl-3">
                {TOC_ITEMS.map((item) => {
                  const isActive = activeSection === item.id;
                  return (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        className={`block text-xs transition-colors ${
                          isActive ? "font-semibold text-[#2F5E41]" : "text-[#5A6158] hover:text-[#1D211D]"
                        }`}
                      >
                        {item.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
