import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Pause, Play, GitBranch, ArrowDown, CheckCircle2, AlertTriangle } from "lucide-react";
import report from "../data/script-history.json";

const steps = ["Save rule", "Upgrade", "Trace calls", "Review"];
const notes = [
  "Record the build and both scripts it calls.",
  "The same command still exists in the new release.",
  "Both child scripts now use Hereby instead of Gulp.",
  "Hold this rule for review before adding it to the prompt.",
];
export function Drift() {
  const reduced = useReducedMotion();
  const [step, set] = useState(0);
  const [play, toggle] = useState(true);
  useEffect(() => {
    if (!play || reduced) return;
    const timer = setInterval(() => set((i) => (i + 1) % 4), 3600);
    return () => clearInterval(timer);
  }, [play, reduced]);
  const changed = step >= 2;
  return (
    <div className="relative overflow-hidden rounded-3xl bg-[#142a23] p-5 text-white shadow-xl sm:p-7">
      <div className="flex items-center justify-between gap-3 font-mono text-xs text-[#d0e6cc]">
        <span className="flex items-center gap-2">
          <GitBranch size={16} /> microsoft/TypeScript
        </span>
        <span className="rounded-full bg-white/10 px-3 py-1.5">{step ? "v5.3.3" : "v4.9.5"}</span>
      </div>
      <div className="mt-6 rounded-xl border border-white/20 bg-[#223e34] px-4 py-3">
        <div className="flex justify-between font-mono text-[10px] uppercase tracking-widest text-[#b3cabe]">
          <span>Remembered command</span>
          <span className="text-[#ceefa3]">{step ? "Same name" : "Saved"}</span>
        </div>
        <div className="mt-1 font-mono text-xl">npm run build</div>
      </div>
      <svg className="block h-12 w-full" viewBox="0 0 400 48" preserveAspectRatio="none" aria-hidden>
        {[100, 300].map((x) => (
          <g key={x}>
            <path
              d={`M200 0 V12 Q200 23 ${x < 200 ? 189 : 211} 23 H${x < 200 ? 111 : 289} Q${x} 23 ${x} 34 V48`}
              stroke="#69867a"
              fill="none"
            />
            {!reduced && (
              <motion.path
                key={step}
                d={`M200 0 V12 Q200 23 ${x < 200 ? 189 : 211} 23 H${x < 200 ? 111 : 289} Q${x} 23 ${x} 34 V48`}
                stroke={changed ? "#ffc48a" : "#d3ffa5"}
                strokeWidth="2"
                fill="none"
                strokeDasharray="160"
                initial={{ strokeDashoffset: "160" }}
                animate={{ strokeDashoffset: "0" }}
                transition={{ duration: 0.8 }}
              />
            )}
          </g>
        ))}
      </svg>
      <div className="grid grid-cols-2 gap-3">
        {["compiler", "tests"].map((name, i) => (
          <div
            key={name}
            className={
              "rounded-xl border p-3 font-mono transition-colors duration-500 " +
              (changed ? "border-[#f2b580]/50 bg-[#402f23]" : "border-white/15 bg-black/15")
            }
          >
            <div className="text-[10px] text-white/70 sm:text-xs">build:{name}</div>
            <motion.div
              key={step}
              initial={reduced ? false : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduced ? 0 : 0.35 + i * 0.15 }}
              className={"mt-2 text-xs sm:text-base " + (changed ? "text-[#ffca91]" : "text-[#daefc3]")}
            >
              {step === 1 ? "checking…" : (changed ? "hereby " : "gulp ") + (i ? "tests" : "local")}
            </motion.div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex min-h-16 items-start gap-3 text-sm leading-relaxed">
        {step === 3 ? (
          <AlertTriangle className="shrink-0 text-orange-300" />
        ) : step === 0 ? (
          <CheckCircle2 className="shrink-0 text-lime-200" />
        ) : (
          <ArrowDown className="shrink-0" />
        )}
        <span>{notes[step]}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {!reduced && (
          <button
            className="p-2"
            aria-label={play ? "Pause trace" : "Play trace"}
            onClick={() => toggle(!play)}
          >
            {play ? <Pause size={15} /> : <Play size={15} />}
          </button>
        )}
        {steps.map((name, i) => (
          <button
            key={name}
            onClick={() => {
              toggle(false);
              set(i);
            }}
            aria-pressed={step === i}
            className={
              "rounded-full px-2.5 py-2 text-xs transition-colors " +
              (step === i ? "bg-[#e0f2bf] text-[#142a23]" : "hover:bg-white/10")
            }
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

const kinds = ["unchanged", "body changed", "dependency changed", "removed"];
const colors = ["#ccdace", "#bc671e", "#7046ad", "#9f3934"];
export function HistoryGrid() {
  const [project, pick] = useState("All");
  const [index, hover] = useState(0);
  const rows = report.rows.filter((r) => project === "All" || project === r.name);
  const item = rows[index] ?? rows[0];
  const missed = rows.filter((r) => r.status === "changed").length;
  return (
    <section id="audit" className="scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-[#2F5E41]">
          Release audit / npm manifests
        </p>
        <select
          aria-label="Filter releases"
          value={project}
          onChange={(e) => {
            pick(e.target.value);
            hover(0);
          }}
          className="rounded-full border bg-white px-4 py-2 text-sm"
        >
          {["All", ...new Set(report.rows.map((r) => r.name))].map((p) => (
            <option key={p} value={p}>
              {p === "All" ? "All five packages" : p}
            </option>
          ))}
        </select>
      </div>
      <h2 className="mt-4 text-3xl font-semibold tracking-tight">
        {missed} of {rows.length} scripts kept their name but changed underneath.
      </h2>
      <p className="my-4 text-sm leading-relaxed text-[#525e55]">
        Each square compares a script across two releases. Select a square to inspect it. A change calls for
        review. It doesn’t prove the old advice would fail.
      </p>
      <div className="rounded-2xl border bg-[#f7f9f5] p-5">
        <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(15px,1fr))" }}>
          {rows.map((r, i) => (
            <motion.button
              key={project + i}
              aria-label={r.name + " " + r.key + " " + r.from + " " + r.kind}
              onMouseEnter={() => hover(i)}
              onFocus={() => hover(i)}
              onClick={() => hover(i)}
              className="aspect-square rounded-[3px] hover:outline"
              style={{ background: colors[kinds.indexOf(r.kind)] }}
              initial={false}
              whileHover={{ scale: 1.25 }}
            />
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-3 text-xs">
          {kinds.map((k, i) => (
            <span key={k}>
              <b style={{ background: colors[i] }} className="mr-1 inline-block h-2.5 w-2.5 rounded-sm" />
              {rows.filter((r) => r.kind === k).length} {k}
            </span>
          ))}
        </div>
        <p className="mt-4 border-t pt-3 font-mono text-xs leading-relaxed">
          {item.name} · {item.from} → {item.to} · npm run {item.key} · {item.kind}
        </p>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#546255]">
        Selected public package versions, three per package. Prettier contributed no comparable scripts. These
        are potential memory checks, not recorded agent failures.{" "}
        <a className="underline" href="https://github.com/Balajinelakurthi07/Pi_memo">
          Project source
        </a>
      </p>
    </section>
  );
}
