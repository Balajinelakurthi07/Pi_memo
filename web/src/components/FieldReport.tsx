import audit from "../data/instruction-audit.json";
import { useState } from "react";
import { ExternalLink } from "lucide-react";

export function FieldReport() {
  const [idx, set] = useState(1);
  const run = audit[idx];
  const source = "https://github.com/" + run.repo + "/blob/" + run.head + "/";
  return (
    <section className="scroll-mt-24" id="field">
      <span className="font-mono text-xs tracking-widest uppercase text-[#2F5E41]">
        Git audit · No model required
      </span>
      <h2 className="my-3 text-3xl font-semibold tracking-tight">Check the instructions you already use.</h2>
      <p className="text-sm leading-relaxed">
        We compared 25 npm command references in two public instruction files with earlier release tags. Three
        references led to changed JavaScript files. Six required workspace resolution, including two of those
        three.
      </p>
      <div className="my-5 flex flex-wrap gap-2">
        {audit.map((item, i) => (
          <button
            className={
              "rounded-full border px-4 py-2 text-xs " + (idx === i ? "bg-[#17372c] text-white" : "")
            }
            aria-pressed={i === idx}
            key={item.doc}
            onClick={() => set(i)}
          >
            {item.repo}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border">
        <div className="flex flex-wrap justify-between gap-3 bg-[#eef3e8] p-4 font-mono text-xs">
          <a
            href={source + run.doc}
            className="inline-flex items-center gap-2 underline"
            target="_blank"
            rel="noreferrer"
          >
            {run.doc}
            <ExternalLink size={14} />
          </a>
          <span>
            {run.tag} → {run.head.slice(0, 8)}
          </span>
        </div>
        {run.items
          .filter((x) => x.withheld)
          .map((item) => (
            <div
              key={item.line + item.command}
              className="grid gap-1 border-t p-4 text-sm sm:grid-cols-[13rem_minmax(0,1fr)]"
            >
              <a
                className="font-mono text-xs underline"
                href={source + run.doc + "#L" + item.line}
                target="_blank"
                rel="noreferrer"
              >
                L{item.line} · {item.command}
              </a>
              <div>
                {item.changed.map((f) => (
                  <a
                    key={f}
                    className="block break-all text-xs text-orange-900 underline"
                    href={source + f}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Changed · {f}
                  </a>
                ))}
                {item.workspace.length > 0 && (
                  <div className="text-xs text-[#5d635c]">Workspace review · {item.workspace.join(", ")}</div>
                )}
              </div>
            </div>
          ))}
        <p className="border-t px-4 py-3 text-sm text-[#416047]">
          {run.items.filter((r) => !r.withheld).length} of {run.items.length} references matched within the
          checks performed.
        </p>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#526051]">
        These checks read files without running the repositories. A changed file does not prove an instruction
        is wrong. Workspace-specific calls are marked for manual review.
      </p>
      <pre className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-[#142a23] p-4 text-xs leading-loose text-white">
        {"node dist/cli.js audit --dir /path/to/" +
          run.repo.split("/")[1] +
          " --instructions " +
          run.doc +
          " --base " +
          run.tag +
          " --json"}
      </pre>
    </section>
  );
}
