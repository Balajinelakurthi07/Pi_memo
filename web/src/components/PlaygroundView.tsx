import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Menu,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import {
  SAMPLE_RULES,
  SESSION_FIXTURES,
  type SessionFixture,
  type TraceEvent,
} from "../data/fixtures";

const PRESET_PROMPTS = [
  { label: "marshmallow-1343", prompt: "Fix @validates regression when None is passed to Schema.load()" },
  { label: "vercel/ms sci-not", prompt: "Add scientific notation support to ms() parsing and run tests" },
  { label: "divide-zero loop", prompt: "Fix divide-by-zero in calculator.py and prevent read thrashing" },
];

export function PlaygroundView() {
  const [sessions, setSessions] = useState<SessionFixture[]>(SESSION_FIXTURES);
  const [selectedId, setSelectedId] = useState<string>(SESSION_FIXTURES[0].id);
  const [sidebarTab, setSidebarTab] = useState<"sessions" | "rules">("sessions");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? sessions[0],
    [sessions, selectedId],
  );

  const [visibleCount, setVisibleCount] = useState<number>(activeSession.events.length);
  const [isPlaying, setIsPlaying] = useState(false);
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});

  // Composer state
  const [promptInput, setPromptInput] = useState("");
  const [mode, setMode] = useState<"baseline" | "guards" | "compaction" | "full">("full");
  const [model, setModel] = useState<"gemini-3.5-flash-lite" | "qwen3.5:9b">("qwen3.5:9b");
  const [sandbox, setSandbox] = useState<"local" | "docker">("docker");
  const [maxTurns, setMaxTurns] = useState<number>(25);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    if (!isPlaying) return;
    if (visibleCount >= activeSession.events.length) {
      setIsPlaying(false);
      setIsRunning(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVisibleCount((c) => Math.min(activeSession.events.length, c + 1));
    }, 520);
    return () => window.clearTimeout(timer);
  }, [isPlaying, visibleCount, activeSession.events.length]);

  const selectSession = (session: SessionFixture) => {
    setSelectedId(session.id);
    setVisibleCount(session.events.length);
    setIsPlaying(false);
    setIsRunning(false);
    setMobileSidebarOpen(false);
  };

  const togglePlay = () => {
    if (visibleCount >= activeSession.events.length) {
      setVisibleCount(1);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const stepForward = () => {
    setIsPlaying(false);
    setVisibleCount((c) => (c >= activeSession.events.length ? 1 : c + 1));
  };

  const toggleExpand = (id: string) => {
    setExpandedEvents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRun = async () => {
    const trimmed = promptInput.trim();
    if (!trimmed || isRunning) return;

    const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
    if (apiUrl) {
      setIsRunning(true);
      try {
        const res = await fetch(`${apiUrl.replace(/\/+$/, "")}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: trimmed, mode, model, sandbox, maxTurns }),
        });
        if (res.ok) {
          const liveSession = (await res.json()) as SessionFixture;
          setSessions((prev) => [liveSession, ...prev]);
          setSelectedId(liveSession.id);
          setVisibleCount(liveSession.events.length);
          setIsRunning(false);
          return;
        }
      } catch {
        // Fall back to deterministic replay simulation if backend is unreachable
      }
    }

    // Static / simulated replay mode
    const lower = trimmed.toLowerCase();
    const template =
      lower.includes("ms") || lower.includes("scientific")
        ? SESSION_FIXTURES[1]
        : lower.includes("divide") || lower.includes("loop") || lower.includes("calculator")
          ? SESSION_FIXTURES[2]
          : SESSION_FIXTURES[0];

    const newId = Math.random().toString(16).slice(2, 10);
    const simulated: SessionFixture = {
      ...template,
      id: newId,
      title: trimmed.length > 26 ? `${trimmed.slice(0, 26)}...` : trimmed,
      prompt: trimmed,
      mode,
      model,
      sandbox,
      timestamp: "just now",
    };

    setSessions((prev) => [simulated, ...prev]);
    setSelectedId(newId);
    setVisibleCount(1);
    setIsRunning(true);
    setIsPlaying(true);
    setPromptInput("");
  };

  const renderEventRow = (ev: TraceEvent) => {
    const isExpanded = Boolean(expandedEvents[ev.id]);

    if (ev.kind === "compaction") {
      return (
        <div
          key={ev.id}
          className="my-2 rounded-lg border border-[#2F5E41]/25 bg-[#E9EDE2] px-3.5 py-2.5 font-mono text-xs text-[#1D211D]"
        >
          <div className="font-semibold text-[#2F5E41]">{ev.title}</div>
          {ev.detail && <div className="mt-0.5 text-[11px] text-[#5A6158]">{ev.detail}</div>}
        </div>
      );
    }

    if (ev.kind === "loop_block") {
      return (
        <div
          key={ev.id}
          className="my-2 rounded-lg border border-[#B45309]/30 bg-[#FEF3C7]/60 px-3.5 py-2.5 font-mono text-xs text-[#92400E]"
        >
          <div className="font-semibold text-[#B45309]">{ev.title}</div>
          {ev.detail && <div className="mt-0.5 text-[11px]">{ev.detail}</div>}
        </div>
      );
    }

    if (ev.kind === "rule_injected") {
      return (
        <div
          key={ev.id}
          className="my-1.5 rounded-lg border border-[#1D4ED8]/25 bg-[#EFF6FF] px-3.5 py-2 font-mono text-xs text-[#1E40AF]"
        >
          <div className="font-semibold text-[#1D4ED8]">{ev.title}</div>
          {ev.detail && <div className="mt-0.5 text-[11px] text-[#1E3A8A]">{ev.detail}</div>}
        </div>
      );
    }

    if (ev.kind === "note") {
      return (
        <div key={ev.id} className="py-1.5 font-mono text-[11px] text-[#5A6158]">
          {ev.title}
        </div>
      );
    }

    return (
      <div key={ev.id} className="py-1 font-mono text-xs">
        <div className="flex items-start justify-between gap-2">
          <div
            className={
              ev.kind === "tool_result"
                ? ev.isError
                  ? "text-[#B45309]"
                  : "text-[#2F5E41]"
                : "text-[#1D211D]"
            }
          >
            {ev.title}
          </div>
          {ev.output && (
            <button
              type="button"
              onClick={() => toggleExpand(ev.id)}
              className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[#E2E5DC] bg-white px-1.5 py-0.5 text-[10px] text-[#5A6158] hover:border-[#1D211D] hover:text-[#1D211D]"
            >
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>output</span>
            </button>
          )}
        </div>
        {ev.output && isExpanded && (
          <pre className="mt-1.5 overflow-x-auto rounded-lg border border-[#E2E5DC] bg-white p-3 text-[11px] leading-relaxed text-[#5A6158]">
            {ev.output}
          </pre>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="relative flex min-h-[680px] overflow-hidden rounded-2xl border border-[#E2E5DC] bg-white shadow-sm">
        {/* Mobile Sidebar Toggle */}
        <button
          type="button"
          onClick={() => setMobileSidebarOpen((v) => !v)}
          className="absolute left-3 top-3 z-30 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E5DC] bg-white text-[#1D211D] lg:hidden"
          aria-label="Toggle sessions sidebar"
        >
          {mobileSidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>

        {/* Left Sidebar */}
        <aside
          className={`${
            mobileSidebarOpen ? "absolute inset-y-0 left-0 z-20 flex" : "hidden lg:flex"
          } w-72 shrink-0 flex-col border-r border-[#E2E5DC] bg-[#F4F6F0] p-4`}
        >
          {/* Tabs */}
          <div className="grid grid-cols-2 rounded-full border border-[#E2E5DC] bg-white p-1">
            <button
              type="button"
              onClick={() => setSidebarTab("sessions")}
              className={`rounded-full py-1.5 font-mono text-xs transition-colors ${
                sidebarTab === "sessions"
                  ? "bg-[#F4F6F0] font-semibold text-[#1D211D]"
                  : "text-[#5A6158] hover:text-[#1D211D]"
              }`}
            >
              Sessions
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("rules")}
              className={`rounded-full py-1.5 font-mono text-xs transition-colors ${
                sidebarTab === "rules"
                  ? "bg-[#F4F6F0] font-semibold text-[#1D211D]"
                  : "text-[#5A6158] hover:text-[#1D211D]"
              }`}
            >
              Rules
            </button>
          </div>

          {/* Sidebar List */}
          <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {sidebarTab === "sessions" ? (
              sessions.map((sess) => {
                const isSelected = sess.id === activeSession.id;
                return (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => selectSession(sess)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? "border-[#2F5E41]/40 bg-[#E9EDE2]"
                        : "border-transparent bg-white/70 hover:border-[#E2E5DC] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 truncate">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            sess.outcome === "PASS" ? "bg-[#2F5E41]" : "bg-[#B45309]"
                          }`}
                        />
                        <span className="truncate text-xs font-semibold text-[#1D211D]">
                          {sess.title}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[#5A6158]">
                        {sess.timestamp}
                      </span>
                    </div>
                    <div className="mt-1.5 font-mono text-[10px] text-[#5A6158]">
                      {sess.model} · {sess.turns} turns · {sess.outcome}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[#5A6158]">
                      {sess.totalTokens.toLocaleString()} tok · {sess.rulesApplied} rules
                    </div>
                  </button>
                );
              })
            ) : (
              SAMPLE_RULES.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-[#E2E5DC] bg-white p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D4ED8]">
                      {rule.id}
                    </span>
                    <span className="font-mono text-[10px] text-[#5A6158]">
                      conf {rule.confidence.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-2 font-medium text-[#1D211D]">{rule.prescription}</p>
                  <p className="mt-1 text-[11px] text-[#5A6158]">{rule.diagnosis}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {rule.triggers.map((kw) => (
                      <span
                        key={kw}
                        className="rounded border border-[#E2E5DC] bg-[#F4F6F0] px-1.5 py-0.5 font-mono text-[10px] text-[#5A6158]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Main Panel */}
        <main className="flex min-w-0 flex-1 flex-col justify-between p-4 sm:p-6">
          {/* Top Mini-Bar */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pl-10 lg:pl-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs text-[#5A6158]">
                  Session: <strong className="text-[#1D211D]">{activeSession.id}</strong> ·{" "}
                  <strong className="text-[#1D211D]">{activeSession.title}</strong>
                </span>
                <span className="rounded-full bg-[#2F5E41]/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#2F5E41]">
                  {activeSession.outcome} · {activeSession.turns} Turns
                </span>
                <span className="rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-0.5 font-mono text-[10px] text-[#5A6158]">
                  {activeSession.mode} · {activeSession.sandbox}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E5DC] bg-white px-3 py-1 font-mono text-xs text-[#1D211D] hover:border-[#1D211D]"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? "Pause" : "Play"}</span>
                </button>
                <button
                  type="button"
                  onClick={stepForward}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E2E5DC] bg-white px-3 py-1 font-mono text-xs text-[#1D211D] hover:border-[#1D211D]"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>Step</span>
                </button>
              </div>
            </div>

            {/* Scrubber bar */}
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E5DC]">
              <div
                className="h-full rounded-full bg-[#2F5E41] transition-all duration-300"
                style={{
                  width: `${Math.round((visibleCount / Math.max(1, activeSession.events.length)) * 100)}%`,
                }}
              />
            </div>

            {/* Trace Output Card */}
            <div className="mt-4 max-h-[370px] overflow-y-auto rounded-xl border border-[#E2E5DC] bg-[#F4F6F0] p-4">
              <div className="mb-2 font-mono text-[11px] text-[#5A6158]">
                Turn-by-turn execution stream ({visibleCount}/{activeSession.events.length} events):
              </div>
              <div className="divide-y divide-[#E2E5DC]/50">
                {activeSession.events.slice(0, visibleCount).map(renderEventRow)}
              </div>
            </div>
          </div>

          {/* Bottom Input Composer */}
          <div className="mt-4 rounded-xl border border-[#E2E5DC] bg-white p-3.5">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#5A6158]">
                <Sparkles className="h-3 w-3" />
                Presets:
              </span>
              {PRESET_PROMPTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setPromptInput(preset.prompt)}
                  className="rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-0.5 font-mono text-[10px] text-[#5A6158] transition-colors hover:border-[#1D211D] hover:text-[#1D211D]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder="Ask Pi-Memo to fix a bug or select a trace to replay..."
              className="w-full resize-none border-0 bg-transparent text-sm text-[#1D211D] placeholder:text-[#8C9489] focus:outline-none"
            />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E5DC] pt-2.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#5A6158]">
                <label className="inline-flex items-center gap-1 rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-1">
                  <span>mode:</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                    className="bg-transparent font-semibold text-[#1D211D] focus:outline-none"
                  >
                    <option value="baseline">baseline</option>
                    <option value="guards">guards</option>
                    <option value="compaction">compaction</option>
                    <option value="full">full</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-1">
                  <span>model:</span>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value as typeof model)}
                    className="bg-transparent font-semibold text-[#1D211D] focus:outline-none"
                  >
                    <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                    <option value="qwen3.5:9b">qwen3.5:9b</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-1">
                  <span>sandbox:</span>
                  <select
                    value={sandbox}
                    onChange={(e) => setSandbox(e.target.value as typeof sandbox)}
                    className="bg-transparent font-semibold text-[#1D211D] focus:outline-none"
                  >
                    <option value="local">local</option>
                    <option value="docker">docker</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 rounded-full border border-[#E2E5DC] bg-[#F4F6F0] px-2.5 py-1">
                  <span>max-turns:</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxTurns}
                    onChange={(e) => setMaxTurns(Number(e.target.value) || 25)}
                    className="w-10 bg-transparent font-semibold text-[#1D211D] focus:outline-none"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={() => void handleRun()}
                disabled={!promptInput.trim() || isRunning}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1D211D] px-4 py-1.5 font-mono text-xs font-medium uppercase tracking-wider text-white transition-colors hover:bg-[#2F5E41] disabled:opacity-45"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>{isRunning ? "Running" : "Run"}</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
