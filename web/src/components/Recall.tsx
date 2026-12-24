import { useState, useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Play, Pause, Check, X } from "lucide-react";
import experiment from "../data/retention.json";

const captions = [
  "The original build log contains a project-specific command.",
  "A shorter log saves space but drops the preparation step.",
  "A matching rule restores the missing command in a fresh prompt.",
  "An obsolete rule steers the model toward the wrong command.",
];
export function Recall() {
  const reduced = useReducedMotion();
  const [playing, play] = useState(!reduced);
  const [step, select] = useState(0);
  const [task, choose] = useState("Invoices");
  useEffect(() => {
    if (!playing || reduced) return;
    const timer = setInterval(() => select((i) => (i + 1) % 4), 4500);
    return () => clearInterval(timer);
  }, [playing, reduced]);
  const runs = experiment.rows.filter((r) => r.name === task);
  const run = runs[step];
  const score = experiment.rows.filter((r) => r.variant === run.variant && r.correct).length;
  return (
    <div className="rounded-3xl bg-[#152b24] p-5 text-[#f2f5e9] shadow-xl sm:p-7">
      <div className="flex items-center justify-between gap-2 font-mono text-xs">
        <span className="tracking-widest text-[#c2e898]">RECALL TEST / 0{step + 1}</span>
        <select
          aria-label="Benchmark task"
          className="rounded-lg bg-[#284039] px-2 py-1.5"
          value={task}
          onChange={(e) => choose(e.target.value)}
        >
          {experiment.rows
            .filter((r) => r.variant === "Original")
            .map((r) => (
              <option key={r.name}>{r.name}</option>
            ))}
        </select>
      </div>
      <p className="mt-5 min-h-16 text-lg leading-snug">{captions[step]}</p>
      <div
        aria-hidden
        className="my-4 grid gap-1"
        style={{ gridTemplateColumns: "repeat(20,minmax(0,1fr))" }}
      >
        {Array.from({ length: 100 }, (_, i) => (
          <motion.i
            key={i}
            className="h-2.5 rounded-sm"
            initial={false}
            animate={{
              backgroundColor:
                i === Math.ceil(run.tokens / 3.3) - 1 && step > 1
                  ? step === 2
                    ? "#c7ff82"
                    : "#ffb578"
                  : i < run.tokens / 3.3
                    ? "#80ab98"
                    : "#28433b",
              scaleY: i < run.tokens / 3.3 ? 1 : 0.55,
            }}
            transition={{ duration: reduced ? 0 : 0.25, delay: reduced ? 0 : i * 0.003 }}
          />
        ))}
      </div>
      <div className="flex justify-between font-mono text-xs text-[#b5ccbe]">
        <span>{run.tokens} prompt tokens</span>
        <span>{score}/3 correct</span>
      </div>
      <motion.div
        key={step + task}
        initial={reduced ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="my-5 rounded-xl border border-white/10 bg-black/20 p-4 font-mono text-xs"
      >
        <div className="text-[#b5ccbe]">Expected · {run.expected}</div>
        <div
          className={
            "mt-2 flex items-center gap-2 break-all text-sm " +
            (run.correct ? "text-[#c7ff82]" : "text-[#ffb578]")
          }
        >
          {run.correct ? <Check size={16} /> : <X size={16} />}
          {run.answer}
        </div>
      </motion.div>
      <div className="flex flex-wrap items-center gap-1">
        {!reduced && (
          <button
            aria-label={playing ? "Pause experiment" : "Play experiment"}
            className="p-2"
            onClick={() => play(!playing)}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
        )}
        {runs.map((r, i) => (
          <button
            key={r.variant}
            aria-pressed={i === step}
            onClick={() => {
              select(i);
              play(false);
            }}
            className={
              "rounded-full px-2.5 py-2 text-xs transition-colors " +
              (step === i ? "bg-[#e0f2bf] text-[#152b24]" : "text-white/80 hover:bg-white/10")
            }
          >
            {r.variant}
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-[#b5ccbe]">
        Recorded locally · {experiment.model} · Three synthetic logs and hand-written rules. Measures the next
        command only.
      </p>
    </div>
  );
}
