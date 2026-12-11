import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

interface LoopNode {
  id: string;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  accent: string;
  explanation: string;
  tokens: number;
}

const ONLINE_NODES: LoopNode[] = [
  {
    id: "compactor",
    label: "Compactor",
    sublabel: "Stage 1 (60%) / Stage 2 (80%)",
    x: 90,
    y: 78,
    accent: "#2F5E41",
    explanation:
      "Stage-1 elides stale reads above 60% budget, shrinking context from 24,040 -> 11,246 tokens (-53%).",
    tokens: 11246,
  },
  {
    id: "retriever",
    label: "RuleRetriever",
    sublabel: "Proactive + Reactive stderr",
    x: 265,
    y: 78,
    accent: "#1D4ED8",
    explanation:
      "Injects matching stack rules on Turn 1 and reactive stderr keyword rules on failed tool results.",
    tokens: 11520,
  },
  {
    id: "llm",
    label: "LLM Boundary",
    sublabel: "RateLimiter + Retry",
    x: 440,
    y: 78,
    accent: "#1D211D",
    explanation:
      "Streams responses through provider adapters with sliding-window pacing and 429/503/fetch backoff.",
    tokens: 13840,
  },
  {
    id: "loop-detector",
    label: "LoopDetector",
    sublabel: "Range-aware thrash guard",
    x: 440,
    y: 196,
    accent: "#B45309",
    explanation:
      "Allows file pagination across disjoint line ranges while blocking >=3 overlapping re-reads or bash sed/cat loops.",
    tokens: 13840,
  },
  {
    id: "sandbox",
    label: "Sandbox",
    sublabel: "LocalSandbox / DockerSandbox",
    x: 265,
    y: 196,
    accent: "#1D211D",
    explanation:
      "Executes read/write/edit/bash inside path-jailed local root or --network none Docker container.",
    tokens: 24040,
  },
  {
    id: "verify-gate",
    label: "VerificationGate",
    sublabel: "Intent + test check",
    x: 90,
    y: 196,
    accent: "#2F5E41",
    explanation:
      "Catches unexecuted intent stops and runs verifyCmd inside Sandbox before marking outcome PASS.",
    tokens: 24040,
  },
];

export function AnimatedArchitectureLoop() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % ONLINE_NODES.length);
    }, 1700);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const activeNode = ONLINE_NODES[activeIndex];
  const tokenPct = Math.min(100, Math.round((activeNode.tokens / 40000) * 100));

  return (
    <div className="rounded-xl border border-[#E2E5DC] bg-[#F4F6F0] p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#5A6158]">
            Interactive Execution &amp; Memory Loop
          </span>
          <h3 className="text-base font-semibold text-[#1D211D]">
            Online Guarded Loop + Offline Zod Distillation
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E5DC] bg-white px-3 py-1.5 font-mono text-xs text-[#1D211D] transition-colors hover:border-[#1D211D]"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex(0)}
            aria-label="Reset loop animation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2E5DC] bg-white text-[#5A6158] transition-colors hover:border-[#1D211D] hover:text-[#1D211D]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* SVG Diagram */}
      <div className="overflow-x-auto rounded-lg border border-[#E2E5DC] bg-white p-3">
        <svg viewBox="0 0 600 320" className="h-auto w-full min-w-[520px]" role="img" aria-label="Pi-Memo Architecture Loop">
          <defs>
            <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,1 L7,4 L0,7 Z" fill="#8C9489" />
            </marker>
          </defs>

          {/* Online Loop Edges */}
          <path d="M 162 78 L 193 78" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />
          <path d="M 337 78 L 368 78" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />
          <path d="M 440 108 L 440 164" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />
          <path d="M 368 196 L 337 196" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />
          <path d="M 193 196 L 162 196" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />
          <path d="M 90 164 L 90 110" stroke="#C7CCC0" strokeWidth="2" markerEnd="url(#arrow)" />

          {/* Moving Pulse */}
          <circle cx={activeNode.x} cy={activeNode.y} r="36" fill={activeNode.accent} opacity="0.12">
            <animate attributeName="r" values="30;42;30" dur="1.5s" repeatCount="indefinite" />
          </circle>

          {/* Online Loop Nodes */}
          {ONLINE_NODES.map((node, idx) => {
            const isActive = idx === activeIndex;
            return (
              <g
                key={node.id}
                onClick={() => {
                  setActiveIndex(idx);
                  setIsPlaying(false);
                }}
                className="cursor-pointer"
              >
                <rect
                  x={node.x - 72}
                  y={node.y - 28}
                  width="144"
                  height="56"
                  rx="10"
                  fill={isActive ? "#F4F6F0" : "#FFFFFF"}
                  stroke={isActive ? node.accent : "#E2E5DC"}
                  strokeWidth={isActive ? "2" : "1.25"}
                />
                <text
                  x={node.x}
                  y={node.y - 4}
                  textAnchor="middle"
                  className="fill-[#1D211D] font-mono text-[11px] font-semibold"
                >
                  {node.label}
                </text>
                <text
                  x={node.x}
                  y={node.y + 13}
                  textAnchor="middle"
                  className="fill-[#5A6158] text-[9.5px]"
                >
                  {node.sublabel}
                </text>
              </g>
            );
          })}

          {/* Offline Memory Loop Strip */}
          <rect x="20" y="252" width="560" height="54" rx="10" fill="#F4F6F0" stroke="#E2E5DC" strokeDasharray="4 3" />
          <text x="36" y="271" className="fill-[#5A6158] font-mono text-[9.5px] uppercase tracking-wider">
            Offline Closed-Loop Memory
          </text>
          <text x="36" y="291" className="fill-[#1D211D] font-mono text-[11px]">
            .pi-memo/episodes.jsonl  --&gt;  PatternDistiller + Zod  --&gt;  .pi-memo/rules.md  --&gt;  RuleRetriever
          </text>
        </svg>
      </div>

      {/* Synchronized status + live token bar */}
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_220px]">
        <div className="rounded-lg border border-[#E2E5DC] bg-white px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: activeNode.accent }}
            />
            <span className="font-mono text-xs font-semibold text-[#1D211D]">
              {activeNode.label}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#5A6158]">{activeNode.explanation}</p>
        </div>

        <div className="rounded-lg border border-[#E2E5DC] bg-white px-3.5 py-2.5">
          <div className="flex items-center justify-between font-mono text-[11px] text-[#5A6158]">
            <span>Context Window</span>
            <span className="font-semibold text-[#2F5E41]">
              {activeNode.tokens.toLocaleString()} tok
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E5DC]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${tokenPct}%`,
                backgroundColor: activeNode.id === "compactor" ? "#2F5E41" : "#1D211D",
              }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[10px] text-[#5A6158]">
            {activeNode.id === "compactor" ? "Stage-1: 24,040 -> 11,246 (-53%)" : "Budget: 40,000 (60% gate)"}
          </p>
        </div>
      </div>
    </div>
  );
}
