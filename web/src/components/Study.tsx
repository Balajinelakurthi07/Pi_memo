import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import large from "../data/paired-qwen3.5-9b.json";
import small from "../data/paired-qwen3.5-4b.json";

const labels = {
  none: "No memory",
  always: "Always inject",
  name: "Script exists",
  manifest: "Match scripts",
  bytes: "Match exact bytes",
  current: "Match parsed code",
};
const reasons: Record<string, string> = {
  unchanged: "The preparation script is unchanged. The old lesson still applies.",
  removed: "The old command no longer exists. Skip the rule.",
  nested: "A nested script now calls a different program. Skip the rule.",
  file: "The npm command stayed the same, but its JavaScript file now generates retired data. Skip the rule.",
  harmless: "A comment changed the file’s bytes. Its parsed code is identical, so the rule stays available.",
  unrelated: "An unrelated lint script changed. The preparation rule still applies.",
};
export function Study() {
  const [size, choose] = useState("9B");
  const [id, setId] = useState("file-invoice");
  const reduced = useReducedMotion();
  const study = size === "9B" ? large : small;
  const row = study.rows.find((r) => r.id === id)!;
  const policies = Object.keys(labels) as (keyof typeof labels)[];
  const result = (r: typeof row, k: keyof typeof labels) => r.pair[r.policy[k] ? "on" : "off"];
  return (
    <section id="benchmarks" className="scroll-mt-24 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-[#2F5E41]">
            Paired experiment · Ollama
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">When did memory help?</h2>
        </div>
        <div className="flex rounded-full border bg-[#f4f6f0] p-1">
          {["9B", "4B"].map((s) => (
            <button
              key={s}
              aria-pressed={s === size}
              className={"rounded-full px-4 py-2 text-xs " + (s === size ? "bg-[#17372c] text-white" : "")}
              onClick={() => choose(s)}
            >
              Qwen {s}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm leading-relaxed text-[#505f54]">
        For each of 30 synthetic tasks, Qwen chose a command twice, with and without a rule. We ran each valid
        choice in a temporary fixture and checked the output. Each policy below picks one of those two
        recorded answers.
      </p>
      <div className="rounded-2xl border p-4 sm:p-6">
        <div className="mb-3 grid grid-cols-[1fr_4rem_3rem_3rem] text-right font-mono text-[10px] uppercase tracking-wide text-[#546255] sm:grid-cols-[1fr_6rem_5rem_5rem]">
          <span className="text-left">Policy</span>
          <span>Passed</span>
          <span>Help</span>
          <span>Harm</span>
        </div>
        {policies.map((k) => {
          const passed = study.rows.filter((r) => result(r, k).passed).length;
          const help = study.rows.filter((r) => result(r, k).passed && !r.pair.off.passed).length;
          const harm = study.rows.filter((r) => !result(r, k).passed && r.pair.off.passed).length;
          return (
            <div
              key={k}
              className="grid grid-cols-[1fr_4rem_3rem_3rem] items-center border-t py-3 text-right text-xs tabular-nums sm:grid-cols-[1fr_6rem_5rem_5rem] sm:text-sm"
            >
              <div className="grid items-center gap-1 text-left sm:grid-cols-[10rem_1fr]">
                <span className={k === "current" ? "font-semibold" : ""}>{labels[k]}</span>
                <div className="h-2 overflow-hidden rounded-full bg-[#edf2e9]">
                  <motion.div
                    className={"h-full rounded-full " + (k === "current" ? "bg-[#275b44]" : "bg-[#8eaa91]")}
                    initial={false}
                    animate={{ width: (passed / 30) * 100 + "%" }}
                    transition={{ duration: reduced ? 0 : 0.55 }}
                  />
                </div>
              </div>
              <span>{passed}/30</span>
              <span className="text-[#25704c]">{help}</span>
              <span className={harm ? "text-amber-800" : ""}>{harm}</span>
            </div>
          );
        })}
        <p className="mt-2 text-xs leading-relaxed text-[#526051]">
          Help counts a wrong answer corrected by memory. Harm counts a correct answer lost. Exact matching
          also withheld useful rules after comment edits.
        </p>
      </div>
      <div className="rounded-2xl bg-[#142a23] p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-xs uppercase tracking-widest text-[#d4ebb7]">
            Inspect a decision
          </span>
          <select
            aria-label="Choose trial"
            className="max-w-full rounded-lg bg-[#284039] px-3 py-2 font-mono text-xs"
            value={id}
            onChange={(e) => setId(e.target.value)}
          >
            {study.rows.map((r) => (
              <option key={r.id}>{r.id}</option>
            ))}
          </select>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {(["off", "on"] as const).map((a) => (
            <div className="rounded-xl border border-white/20 p-4" key={a}>
              <small className="text-white/75">
                {a === "on" ? "With the stored rule" : "Without the stored rule"}
              </small>
              <div className="mt-2 break-words font-mono text-base">{row.pair[a].raw}</div>
              <p className={"mt-1 text-xs " + (row.pair[a].passed ? "text-[#caf6a8]" : "text-orange-300")}>
                {row.pair[a].passed ? "Pass" : "Fail"} · {row.pair[a].tokens} prompt tokens
              </p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm leading-relaxed">
          <b className="text-[#ccefa4]">{row.policy.current ? "Keep" : "Withhold"} · </b>
          {reasons[row.kind]}
        </p>
        <details className="mt-4 border-t border-white/20 pt-3 text-xs leading-relaxed text-white/80">
          <summary className="cursor-pointer">View task and rule</summary>
          <p className="my-2 whitespace-pre-wrap">{row.prompt}</p>
          <p>
            Run npm run {row.old} before the {id.split("-").at(-1)} tests.
          </p>
        </details>
      </div>
      <p className="text-xs leading-relaxed text-[#526051]">
        One sample per condition. The release note gives a strong clue when a command moves. These scores
        measure one-step selection on purpose-built cases, not autonomous bug repair. The 9B cases informed
        the checker’s design.
      </p>
    </section>
  );
}
