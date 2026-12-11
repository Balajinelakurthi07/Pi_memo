import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { LOCAL_ABLATION_ROWS, REAL_WORLD_BENCHMARKS } from "../data/fixtures";
import { AnimatedArchitectureLoop } from "./AnimatedArchitectureLoop";

interface OverviewViewProps {
  onLaunchPlayground: () => void;
}

const TOC_ITEMS = [
  { id: "summary", label: "Summary" },
  { id: "architecture", label: "Architecture Loop" },
  { id: "subsystems", label: "Core Subsystems" },
  { id: "benchmarks", label: "Benchmarks" },
  { id: "quickstart", label: "Quick Start" },
  { id: "references", label: "References" },
];

const CLI_SNIPPETS = [
  {
    label: "Run (Local Sandbox)",
    cmd: 'pi-memo run --dir /path/to/repo --mode full --provider google --model gemini-flash-latest --sandbox local --prompt "Fix the failing unit test"',
  },
  {
    label: "Run (Docker + Ollama)",
    cmd: 'pi-memo run --dir /path/to/repo --mode full --provider ollama --model qwen3.5:9b --sandbox docker --max-turns 25 --verify-cmd "pytest -q" --prompt "Fix the regression"',
  },
  {
    label: "Distill, Memory & History",
    cmd: "pi-memo distill --dir /path/to/repo --provider ollama --model qwen3.5:9b\npi-memo memory --dir /path/to/repo\npi-memo history --dir /path/to/repo",
  },
];

export function OverviewView({ onLaunchPlayground }: OverviewViewProps) {
  const [activeSection, setActiveSection] = useState("summary");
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
      { rootMargin: "-20% 0px -65% 0px" },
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
      <section id="hero" className="hero-sage-gradient border-b border-[#E2E5DC]/70 pb-14 pt-14 sm:pb-16 sm:pt-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#5A6158]">
            Local-First Agent Harness
          </p>
          <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight text-[#1D211D] sm:text-5xl sm:leading-[1.12]">
            Deterministic guards, cache-aware compaction, and git-tracked rule memory.
          </h1>
          <p className="mt-4 font-mono text-xs text-[#5A6158]">Pi-Memo · 2026</p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onLaunchPlayground}
              className="inline-flex items-center gap-2 rounded-full bg-[#1D211D] px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-white transition-colors hover:bg-[#2F5E41]"
            >
              <span>Launch Playground</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <a
              href="https://github.com/Balajinelakurthi07/Pi_memo"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-[#1D211D]/25 bg-white/80 px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-[#1D211D] transition-colors hover:border-[#1D211D] hover:bg-white"
            >
              <span>View Source</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* 2-Column Body */}
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_220px]">
          <div className="space-y-14">
            {/* 1. Summary Card */}
            <section id="summary" className="scroll-mt-24">
              <div className="rounded-xl border border-[#E2E5DC] border-l-4 border-l-[#2F5E41] bg-[#F4F6F0] p-6">
                <p className="text-sm leading-relaxed text-[#1D211D] sm:text-base">
                  <strong>Pi-Memo</strong> wraps a minimal streaming coding-agent loop with deterministic
                  read-thrashing guards, verification-gated completion, two-stage context compaction, and
                  closed-loop episodic rule distillation. All session transcripts, failure transitions, and
                  learned rules live locally under <code className="rounded bg-white px-1.5 py-0.5 text-xs">.pi-memo/</code>.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {[
                    { label: "36–53% Token Reduction", cls: "border-[#2F5E41]/30 bg-white text-[#2F5E41]" },
                    { label: "780/780 marshmallow pytest", cls: "border-[#2F5E41]/30 bg-white text-[#2F5E41]" },
                    { label: "0 False Loop Blocks", cls: "border-[#B45309]/30 bg-white text-[#B45309]" },
                    { label: "4 LLM Providers", cls: "border-[#1D4ED8]/30 bg-white text-[#1D4ED8]" },
                  ].map((badge) => (
                    <span
                      key={badge.label}
                      className={`rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  ))}
                </div>
              </div>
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
                    title: "Closed-Loop Memory",
                    path: "src/memory/episode-store.ts · pattern-distiller.ts",
                    desc: "EpisodeRecorder captures failure->recovery pairs into episodes.jsonl. PatternDistiller clusters by (stack, normalizedErrorClass) and distills Zod-validated rules into git-committable .pi-memo/rules.md.",
                  },
                  {
                    icon: Cpu,
                    accent: "#1D211D",
                    title: "Sandboxes & Providers",
                    path: "src/sandbox/ · src/providers/registry.ts",
                    desc: "Switch cleanly between path-jailed LocalSandbox and --network none DockerSandbox. Unified registry supports Google Gemini, OpenAI-compatible APIs, Anthropic, and zero-key local Ollama.",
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
            <section id="benchmarks" className="scroll-mt-24 space-y-6">
              <div>
                <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">
                  Evaluation
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#1D211D]">
                  Real-world verification &amp; local ablation
                </h2>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E2E5DC]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E2E5DC] bg-[#F4F6F0] font-mono text-[11px] uppercase tracking-wider text-[#5A6158]">
                    <tr>
                      <th className="px-4 py-3">Repository</th>
                      <th className="px-4 py-3">Task</th>
                      <th className="px-4 py-3">Model</th>
                      <th className="px-4 py-3">Outcome</th>
                      <th className="px-4 py-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DC]">
                    {REAL_WORLD_BENCHMARKS.map((row) => (
                      <tr key={row.repo} className="bg-white">
                        <td className="px-4 py-3 font-mono font-medium text-[#1D211D]">{row.repo}</td>
                        <td className="px-4 py-3 text-[#5A6158]">{row.task}</td>
                        <td className="px-4 py-3 font-mono text-[#5A6158]">{row.provider}</td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-[#2F5E41]/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#2F5E41]">
                            {row.outcome}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#5A6158]">{row.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E2E5DC]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E2E5DC] bg-[#F4F6F0] font-mono text-[11px] uppercase tracking-wider text-[#5A6158]">
                    <tr>
                      <th className="px-4 py-3">Local 16-Task Ablation (gemini-3.5-flash-lite, RPM=13)</th>
                      <th className="px-4 py-3 text-right">Pass@1</th>
                      <th className="px-4 py-3 text-right">Avg Turns</th>
                      <th className="px-4 py-3 text-right">Avg Tokens</th>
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
                <strong className="text-[#1D211D]">Ceiling note:</strong> Strong cloud models already saturate
                small synthetic local fixtures at 100% Baseline, so extra scaffolding shows a ceiling effect here.
                Our next evaluation phase targets local 9B (<code className="text-[#1D211D]">qwen3.5:9b</code>) and
                SWE-bench Lite Docker runs where context limits and cross-episode memory have high leverage.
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
                  <div key={item.label} className="overflow-hidden rounded-xl border border-[#E2E5DC] bg-[#F4F6F0]">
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
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A6158]">
                References
              </span>
              <ol className="list-decimal space-y-2 pl-5 text-xs leading-relaxed text-[#5A6158]">
                <li>
                  <strong className="text-[#1D211D]">Experience Distillation &amp; Harness Memory (MemoHarness)</strong>:
                  Huang, Y., Wang, W., et al. (2026). <em>MemoHarness: Agent Harnesses That Learn from Experience</em>.{" "}
                  <a
                    href="https://arxiv.org/abs/2607.14159"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#1D4ED8] underline underline-offset-2"
                  >
                    arXiv:2607.14159
                  </a>
                </li>
                <li>
                  <strong className="text-[#1D211D]">Working-Context Compaction (CompAct-Bench)</strong>:
                  Chen, J., et al. (2026). <em>CompAct-Bench: A Benchmark for Working-Context Compaction in Long-Horizon Agent Tasks</em>.{" "}
                  <a
                    href="https://arxiv.org/abs/2611.25673"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#1D4ED8] underline underline-offset-2"
                  >
                    arXiv:2611.25673
                  </a>
                </li>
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
                          isActive
                            ? "font-semibold text-[#2F5E41]"
                            : "text-[#5A6158] hover:text-[#1D211D]"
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
