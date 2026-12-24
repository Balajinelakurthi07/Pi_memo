import runs from "../data/workflow-summary.json";
import { useState } from "react";
const names = ["No memory", "Unpinned rule", "Checked rule"];
export function Workflow() {
  const [tool, selectTool] = useState(0);
  const [task, selectCase] = useState("inventory-renamed");
  const experiment = runs[tool];
  const trial = experiment.cases.find((c) => c.id === task)!;
  return (
    <section id="workflow" className="scroll-mt-24">
      <span className="font-mono text-xs uppercase tracking-widest text-[#2F5E41]">
        Tool loop · 96 runs · Qwen 9B
      </span>
      <h2 className="my-3 text-3xl font-semibold tracking-tight">Did memory improve the final edit?</h2>
      <p className="text-sm leading-relaxed">
        All three policies tied on final file correctness within each tool setup. We asked Qwen to repair one
        field in 16 synthetic JSON pipelines. Each run had seven turns. A separate scorer checked the entire
        saved file.
      </p>
      <div className="my-5 inline-flex flex-wrap gap-1 rounded-full border bg-[#f4f6f0] p-1">
        {["Restricted shell", "Fixed check"].map((t, i) => (
          <button
            key={t}
            onClick={() => selectTool(i)}
            aria-pressed={i === tool}
            className={"rounded-full px-4 py-2 text-xs " + (i === tool ? "bg-[#17372c] text-white" : "")}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border p-4 sm:px-6">
        <div className="grid grid-cols-[1fr_3rem_3rem_4rem] text-right font-mono text-[10px] uppercase text-[#526051] sm:grid-cols-[1fr_6rem_6rem_6rem]">
          <span className="text-left">Policy</span>
          <span>First</span>
          <span>Final</span>
          <span>Verified</span>
        </div>
        {experiment.stats.map((row, i) => (
          <div
            className="mt-3 grid grid-cols-[1fr_3rem_3rem_4rem] border-t pt-3 text-right text-xs tabular-nums sm:grid-cols-[1fr_6rem_6rem_6rem] sm:text-sm"
            key={row.policy}
          >
            <span className="text-left">{names[i]}</span>
            <span>{row.first}/16</span>
            <strong>{row.passed}/16</strong>
            <span>{row.verified}/16</span>
          </div>
        ))}
        <p className="mt-4 text-xs leading-relaxed text-[#526051]">
          First counts correct initial edits. Final counts correct saved files. Verified requires a successful
          final gate before the turn limit. The executor simulated npm test by comparing JSON.
        </p>
      </div>
      <div className="mt-4 rounded-2xl border border-[#dce6d7] bg-[#f4f7ef] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="workflow-case" className="text-sm font-semibold">
            Inspect a workflow
          </label>
          <select
            className="max-w-full rounded-md border bg-white p-2 font-mono text-xs"
            id="workflow-case"
            aria-label="Choose workflow"
            value={task}
            onChange={(e) => selectCase(e.target.value)}
          >
            {experiment.cases.map((c) => (
              <option key={c.id}>{c.id}</option>
            ))}
          </select>
        </div>
        <div className="my-3 text-xs">
          Expected <code>npm run {trial.solution}</code>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {trial.results.map((r, i) => (
            <div className="rounded-xl border bg-white p-3" key={i}>
              <div className="text-xs font-semibold">{names[i]}</div>
              <div className="my-2 break-words font-mono text-xs leading-loose">
                {r.edits.join(" → ") || "No edits"}
              </div>
              <p className="text-xs text-[#526051]">
                {r.turns} turns · {r.rules ? "Rule used" : "No rule"}
              </p>
              <p className={"mt-2 text-xs " + (r.verified ? "text-green-800" : "text-orange-800")}>
                {r.verified ? "Verified" : r.passed ? "Correct, unverified" : "Incorrect"}
              </p>
            </div>
          ))}
        </div>
        <details className="mt-3 text-xs leading-relaxed">
          <summary className="cursor-pointer">Read the task</summary>
          <p className="mt-2">{trial.prompt}</p>
        </details>
      </div>
      <p className="mt-4 text-sm leading-relaxed">
        {tool === 0
          ? "The shell tool accepted only npm test. On inventory-renamed the agent ran out of turns. A diagnostic replay showed it trying unsupported commands."
          : "We replaced the shell with a single check tool and updated the system prompt. The failed case recovered under all policies. Both changes and run-to-run variation could affect the result."}
      </p>
      <p className="mt-3 text-sm leading-relaxed">
        A counterexample appears in{" "}
        <button className="underline underline-offset-2" onClick={() => selectCase("inventory-equivalent")}>
          inventory-equivalent
        </button>
        . A refactor changed the syntax while keeping behavior. Pi-Memo withheld a helpful rule, and the first
        edit was wrong.
      </p>
    </section>
  );
}
