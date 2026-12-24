import type { SessionFixture, TraceEvent } from "./fixtures";

// The CLI writes auxiliary records before the conversation, not interleaved.
export function parseTranscript(raw: string): SessionFixture {
  const [meta, ...rows] = raw
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  if (
    meta.type !== "session_meta" ||
    !/^[a-f0-9]{8}$/.test(meta.id) ||
    typeof meta.prompt !== "string" ||
    typeof meta.model !== "string" ||
    !["baseline", "guards", "compaction", "full"].includes(meta.mode) ||
    !["success", "failure", "max_turns_reached"].includes(meta.outcome) ||
    !Number.isInteger(meta.turns)
  )
    throw new Error("Invalid session");
  const events: TraceEvent[] = [];
  let turn = 0;
  function add(kind: TraceEvent["kind"], title: string, output?: string, isError = false) {
    events.push({ id: String(events.length), turn, kind, title, output, isError });
  }
  const extras = rows.filter((r) => ["compaction_event", "rule_check", "rule_injection"].includes(r.type));
  const messages = rows.filter((r) => r.role);
  // A resumed conversation may include several earlier assistant turns.
  const prior = Math.max(0, messages.filter((r) => r.role === "assistant").length - meta.turns);
  function emit(row: (typeof rows)[number]) {
    if (row.type === "compaction_event")
      add("compaction", `Turn ${row.turn} · Compaction · ${row.tokensBefore} → ${row.tokensAfter} tokens`);
    if (row.type === "rule_check")
      add(
        "note",
        `Turn ${row.turn} · ${row.id} · ${row.withheld ? "Withheld" : "Checked"} · ${row.status} ${(row.reasons ?? []).join(", ")}`,
      );
    if (row.type === "rule_injection") add("rule_injected", "Rules · " + row.rules.join(", "));
  }
  const pending = new Map<number, typeof rows>();
  for (const row of extras) {
    const position = prior + Number(row.turn ?? 1) + (row.type === "compaction_event" ? 1 : 0);
    if (!pending.has(position)) pending.set(position, []);
    pending.get(position)!.push(row);
  }
  for (const row of messages) {
    if (row.role === "assistant") {
      turn++;
      pending.get(turn)?.forEach(emit);
      pending.delete(turn);
    }
    const blocks =
      typeof row.content === "string" ? [{ type: "text", text: row.content }] : (row.content ?? []);
    const text = blocks
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    if (row.role === "toolResult") {
      add("tool_result", `${row.toolName} · ${row.isError ? "error" : "result"}`, text, !!row.isError);
    } else if (text.startsWith("[Verification Gate Failed")) {
      add("tool_result", text, undefined, true);
    } else if (text) {
      add("assistant_text", `${row.role === "assistant" ? "Assistant · " + turn : row.role}  —  ${text}`);
    }
    for (const b of blocks)
      if (b.type === "toolCall") add("tool_call", "→ " + b.name, JSON.stringify(b.arguments, null, 2));
    if (row.errorMessage) add("tool_result", "Request failed · " + row.errorMessage, undefined, true);
  }
  for (const list of pending.values()) list.forEach(emit);
  if (!events.length) throw new Error("Empty session");
  return {
    id: "local-" + meta.id,
    title: meta.prompt.slice(0, 35),
    prompt: meta.prompt,
    verification: ["verified", "unverified", "failed"].includes(meta.verification)
      ? meta.verification
      : undefined,
    model: meta.model,
    provider: String(meta.provider),
    mode: meta.mode,
    sandbox: meta.sandbox === "docker" ? "docker" : meta.sandbox === "local" ? "local" : "unknown",
    outcome: meta.outcome === "success" ? "SUCCESS" : meta.outcome === "failure" ? "FAIL" : "MAX_TURNS",
    turns: meta.turns,
    timestamp: new Date(Number(meta.timestamp)).toLocaleDateString(),
    totalTokens: Number(meta.totalTokens),
    compactions: Number(meta.compactionEvents ?? 0),
    loopBlocks: Number(meta.loopBlocks ?? 0),
    rulesApplied: Number(meta.rulesInjected ?? 0),
    events,
  };
}
