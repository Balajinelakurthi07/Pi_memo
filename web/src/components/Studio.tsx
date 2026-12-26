import { useEffect, useState } from "react";
import { parseTranscript } from "../data/transcript";
import type { SessionFixture } from "../data/fixtures";

type Rule = {
  utility?: {
    status: string;
    revision: string;
    seen: number;
    helpful: number;
    harmful: number;
    unknown: number;
    weight: number;
    rows: { source: string; id: string; time: number; verification: string; vote: string | null }[];
  };
  id: string;
  draft: boolean;
  paths?: string[];
  diagnosis: string;
  prescription: string;
  missing: string[];
  workspace: string[];
  changed: string[];
  status: string;
  withheld: boolean;
  triggerKeywords: string[];
  sourceEpisodeIds: string[];
};
type Run = { id: string; parentId?: string; verification?: string; outcome: string; prompt: string };
type State = {
  root: string;
  model: string;
  sandbox: string;
  auto: boolean;
  learning: { tokens: number; cached: number; unknown: number };
  sessions: Run[];
  rules: Rule[];
  diff: string;
};
const token = location.hash.slice(8);
async function api(route: string, data: object = {}) {
  const response = await fetch("/" + route, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (response.status === 403) throw Error("Reopen the private URL printed by the CLI.");
  const value = await response.json();
  if (!response.ok) throw Error(value.error);
  return value;
}
export function Studio() {
  const [state, set] = useState<State>();
  const [id, select] = useState("");
  const [trace, show] = useState<SessionFixture>();
  const [tab, go] = useState("Chat");
  const [prompt, write] = useState("");
  const [busy, wait] = useState(false);
  const [note, say] = useState("");
  const current = state?.sessions.find((s) => s.id === id);
  async function action(route: string, args: object = {}, target = id) {
    wait(true);
    say("");
    try {
      if (route !== "state") {
        const result = await api(route, args);
        if (route === "run") {
          target = result.id;
          write("");
          say(result.warning);
        }
        if (route === "draft") say(result.count + " candidate rules produced this time.");
      }
      set(await api("state"));
      show(target ? parseTranscript(await api("session", { id: target })) : undefined);
      select(target);
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void action("state");
  }, []);
  return (
    <div className="mx-auto max-w-6xl p-5">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Local workspace</h1>
          <p className="break-all font-mono text-xs">
            {state?.root} · {state?.model} · {state?.sandbox}
          </p>
        </div>
        <div className="flex gap-1 rounded-full bg-[#edf1e7] p-1">
          {["Chat", "Rules", "Diff"].map((t) => (
            <button
              key={t}
              onClick={() => go(t)}
              className={"rounded-full px-5 py-2 text-sm " + (t === tab ? "bg-[#1d3025] text-white" : "")}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      {note && (
        <p role="status" className="mb-3 rounded-xl bg-amber-50 p-4">
          {note}
        </p>
      )}
      {busy && (
        <p role="status" className="mb-3 motion-safe:animate-pulse">
          Working…
        </p>
      )}
      {state && (
        <fieldset disabled={busy} className="min-w-0 disabled:opacity-70">
          {tab === "Chat" && (
            <div className="grid gap-4 md:grid-cols-[255px_minmax(0,1fr)]">
              <aside className="max-h-[60vh] overflow-auto rounded-2xl bg-[#f4f6f0] p-3">
                <button className="pill w-full" onClick={() => action("state", {}, "")}>
                  + New conversation
                </button>
                {state.sessions.map((s) => (
                  <button
                    key={s.id}
                    className={
                      "mt-2 block w-full rounded-xl p-3 text-left text-sm " +
                      (s.id === id ? "bg-white shadow-sm" : "hover:bg-white")
                    }
                    onClick={() => action("state", {}, s.id)}
                  >
                    <div className="truncate">{s.prompt}</div>
                    <small>
                      {s.id} · {s.verification ?? "unknown"} · {s.outcome}
                    </small>
                  </button>
                ))}
              </aside>
              <main className="min-w-0 rounded-2xl border p-5">
                {current?.parentId && (
                  <button className="underline" onClick={() => action("state", {}, current.parentId)}>
                    ← Previous turn · {current.parentId}
                  </button>
                )}
                <div className="trace-list my-4 max-h-[48vh] min-h-40 overflow-auto text-sm">
                  {!trace && <p>Start a task or select a saved run to continue from its history.</p>}
                  {trace?.events.map((e) => (
                    <div
                      key={e.id}
                      className="mb-2 whitespace-pre-wrap break-words rounded-xl bg-[#f4f6f0] p-3"
                    >
                      {e.title}
                      {e.output && (
                        <details>
                          <summary>Details</summary>
                          <pre className="overflow-auto text-xs">{e.output}</pre>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
                <textarea
                  className="w-full rounded-xl border p-3"
                  value={prompt}
                  onChange={(e) => write(e.target.value)}
                  placeholder="Describe the change or ask a follow-up"
                />
                <p className="my-2 text-xs">
                  The agent can edit files and execute shell commands. Use a trusted, disposable checkout.
                </p>
                <button
                  className="pill"
                  disabled={!prompt.trim()}
                  onClick={() => action("run", { prompt, id })}
                >
                  {id ? "Continue session" : "Run task"}
                </button>
              </main>
            </div>
          )}
          {tab === "Rules" && (
            <div className="space-y-4">
              <p>
                Automatic drafts {state.auto ? "on" : "off"} · Only approved rules are eligible for retrieval.
                Changed scripts and tracked JavaScript files can block injection.
              </p>
              <p className="font-mono text-sm">
                {state.learning.tokens.toLocaleString()} recorded distillation tokens · {state.learning.cached} cached drafts
                {state.learning.unknown > 0 && ` · ${state.learning.unknown} missing usage records`}
              </p>
              <button className="pill" onClick={() => action("draft")}>
                Generate drafts from episodes
              </button>
              {!state.rules.length && (
                <p>No rules yet. Drafting needs matching recoveries in at least two verified episodes.</p>
              )}
              {state.rules.map((r) => (
                <div key={String(r.draft) + r.id} className="space-y-3 rounded-xl border p-5">
                  <p className="font-mono text-xs">
                    {r.id} · {r.draft ? "Draft" : "Active file"} · {r.triggerKeywords.join(", ")}
                  </p>
                  <strong>{r.prescription}</strong>
                  <p>{r.diagnosis}</p>
                  {r.paths?.length && (
                    <p className="font-mono text-sm">
                      {r.draft ? "Suggested scope" : "Scope"} · {r.paths.join(", ")}
                    </p>
                  )}
                  {r.utility && (
                    <div className="rounded-xl bg-[#f1f5eb] p-4 space-y-3">
                      <div className="flex flex-wrap justify-between gap-2 items-center">
                        <strong className="text-sm">Memory feedback</strong>
                        <span
                          role="status"
                          className={
                            "rounded-full text-xs uppercase font-mono tracking-wider px-3 py-1 " +
                            (r.utility.status === "active" ? "bg-green-200" : "bg-orange-200")
                          }
                        >
                          {r.utility.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          ["Helpful", r.utility.helpful],
                          ["Harmful", r.utility.harmful],
                          ["Uncertain / open", r.utility.unknown],
                          ["Rank weight", r.utility.weight.toFixed(2) + "×"],
                        ].map(([k, v]) => (
                          <div key={k} className="bg-white rounded-lg p-3">
                            <div className="text-xs text-gray-600">{k}</div>
                            <strong className="text-xl">{v}</strong>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs">
                        {r.utility.status === "retired"
                          ? "Excluded from future prompts. The rule and its evidence remain on disk."
                          : "Rate the effect of this advice separately from the test outcome. Two more harmful than helpful ratings retire it."}
                      </p>
                      {r.utility.status === "retired" && (
                        <button
                          className="pill"
                          disabled={busy}
                          onClick={() => {
                            if (confirm("Archive these ratings and start a fresh review cycle?"))
                              void action("restore", { id: r.id, revision: r.utility!.revision });
                          }}
                        >
                          Restore rule
                        </button>
                      )}
                      <div className="max-h-60 overflow-auto">
                        {r.utility.rows.map((row) => (
                          <div
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 border-t border-black/10"
                          >
                            <button
                              className="text-xs underline"
                              onClick={() => {
                                go("Chat");
                                void action("state", {}, row.id);
                              }}
                            >
                              {row.id} · {row.verification} · {row.source}
                            </button>
                            <div className="flex gap-1">
                              {["helpful", "harmful", "uncertain"].map((text) => (
                                <button
                                  key={text}
                                  disabled={busy}
                                  aria-pressed={row.vote === text}
                                  className={
                                    "text-xs rounded-full px-3 py-2 capitalize transition-colors " +
                                    (row.vote === text
                                      ? "bg-[#183729] text-white"
                                      : "bg-white hover:bg-green-100")
                                  }
                                  onClick={() =>
                                    action("feedback", {
                                      id: r.id,
                                      session: row.id,
                                      text,
                                      revision: r.utility!.revision,
                                    })
                                  }
                                >
                                  {text}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <p className="break-all text-xs">
                    Source episodes · {r.sourceEpisodeIds.join(", ") || "unknown"}
                  </p>
                  <p className="font-mono text-xs">Script check · {r.status}</p>
                  {!!r.changed.length && (
                    <p className="text-amber-800">
                      Withheld · dependencies changed for {r.changed.join(", ")}. Review the current scripts
                      before saving.
                    </p>
                  )}
                  {r.workspace?.length > 0 && (
                    <p className="text-amber-800">
                      Manual workspace review required for {r.workspace.join(", ")}
                    </p>
                  )}
                  {!!r.missing.length && (
                    <p className="text-amber-800">
                      Withheld · missing or unavailable dependencies {r.missing.join(", ")}
                    </p>
                  )}
                  {r.draft ? (
                    <button
                      className="pill"
                      disabled={r.withheld}
                      onClick={() => {
                        const text = window.prompt(
                          "Review file scope. Use comma-separated paths or leave blank for keyword matching.",
                          r.paths?.join(", ") ?? "",
                        );
                        if (text !== null) void action("approve", { id: r.id, text });
                      }}
                    >
                      Approve
                    </button>
                  ) : (
                    <>
                      <button
                        className="pill"
                        onClick={() => {
                          const text = window.prompt(
                            "Saving re-approves the current script definitions. Edit advice",
                            r.prescription,
                          );
                          if (text) void action("edit", { id: r.id, text });
                        }}
                      >
                        Edit
                      </button>
                      <button
                        className="ml-5 text-red-800"
                        onClick={() => {
                          if (confirm("Remove this rule from rules.md?")) void action("delete", { id: r.id });
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          {tab === "Diff" && (
            <>
              <p className="mb-3">
                Tracked workspace changes since HEAD, including pre-existing edits. Untracked files are
                excluded.
              </p>
              <pre className="overflow-auto rounded-xl bg-[#122720] p-5 text-xs text-white">
                {(state.diff || "No tracked changes").split("\n").map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.startsWith("+") ? "text-lime-300" : line.startsWith("-") ? "text-orange-300" : ""
                    }
                  >
                    {line + "\n"}
                  </div>
                ))}
              </pre>
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
