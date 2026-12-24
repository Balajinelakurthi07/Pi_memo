import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ExternalLink, ArrowRight } from "lucide-react";
import study from "../data/path-study.json";
import run from "../data/test-evidence.json";

const trials = run.results.filter((r) => r.cmd.startsWith("python"));
export function PathStudy() {
  const [idx, set] = useState(0);
  const trial = trials[idx];
  const reduced = useReducedMotion();
  return (
    <section id="paths" className="scroll-mt-24">
      <span className="font-mono text-xs uppercase tracking-widest text-[#2F5E41]">
        Historical case · Pyflow
      </span>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">The command passed. Zero tests ran.</h2>
      <p className="my-4 text-sm leading-relaxed">
        Pyflow’s instructions pointed to a test folder that had moved. Piping pytest through <code>tail</code>{" "}
        hid the failure. Try the three recorded runs below, reproduced with a tiny local fixture.
      </p>
      <div className="rounded-2xl bg-[#142a23] p-4 text-white sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {["Exit status only", "Require tests", "Correct the path"].map((label, i) => (
            <button
              key={label}
              aria-pressed={idx === i}
              onClick={() => set(i)}
              className={
                "rounded-full border border-white/25 px-3 py-2 text-xs font-medium " +
                (idx === i ? "bg-[#d4ecb8] text-[#142a23]" : "text-white")
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-white/15 bg-black/20 p-4 font-mono text-xs leading-loose sm:text-sm">
          <div className="break-words">$ {trial.cmd}</div>
          <motion.div
            key={idx}
            initial={{ opacity: reduced ? 1 : 0 }}
            animate={{ opacity: 1 }}
            className="mt-3 min-h-12 whitespace-pre-line text-[#dce1d9]"
          >
            {run.logs[idx === 2 ? 1 : 0].replace(/\n+/g, "\n").replace(/ +\[/, " [")}
          </motion.div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-xs">
          <span>Shell exit 0</span>
          <ArrowRight size={16} />
          <span>{trial.requireTests ? "--require-tests" : "Default"}</span>
          <ArrowRight size={16} />
          <b className={idx === 2 ? "text-[#ccefa4]" : "text-amber-200"}>
            {idx === 0 ? "False pass" : trial.verification === "failed" ? "Rejected" : "Verified"}
          </b>
        </div>
        <p aria-live="polite" className="mt-3 min-h-10 text-sm leading-relaxed text-white/90">
          {
            [
              "The shell returned the status of tail. An exit-only gate accepted an empty run.",
              "The opt-in check looks for a passing pytest or Node TAP summary. Empty and unknown reports fail.",
              "A real test ran in the new folder. The check can now accept this run. Test quality still matters.",
            ][idx]
          }
        </p>
      </div>
      <h3 className="mb-2 mt-6 text-lg font-semibold">Three missing paths in published examples</h3>
      <p className="mb-3 text-sm leading-relaxed">
        We checked the Git trees from{" "}
        <a className="underline" href="https://arxiv.org/abs/2611.09802" target="_blank" rel="noreferrer">
          When Instruction Files Go Stale
        </a>
        . Select a source line to see the original instruction.
      </p>
      <div className="divide-y rounded-2xl border">
        {study.map((s) => {
          const row = s.items.find((r) => r.path === s.target)!;
          const base = "https://github.com/" + s.repo;
          return (
            <div key={s.repo} className="grid items-center gap-2 p-4 text-xs sm:grid-cols-[11rem_1fr]">
              <a
                className="underline"
                href={base + "/blob/" + s.base + "/" + s.doc + "#L" + row.line}
                target="_blank"
                rel="noreferrer"
              >
                <span className="font-semibold">{s.repo}</span>
                <br />
                {s.doc} · L{row.line} <ExternalLink className="inline" size={12} />
              </a>
              <div className="break-all font-mono">
                <div className="text-orange-900">Absent · {s.target}</div>
                <div className="mt-1 text-[#225c41]">Inspect · {row.suggestions[0]}</div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#526051]">
        We knew these examples during development. The audit found 8 absent paths among 65 references. The
        other five flags are unclassified. Suggestions use path similarity and require review. No public
        project code was executed.
      </p>
    </section>
  );
}
