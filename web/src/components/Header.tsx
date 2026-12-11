import { ArrowRight, Github, Terminal } from "lucide-react";

export type AppView = "overview" | "playground";

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export function Header({ activeView, onNavigate }: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#E2E5DC] bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <button
          type="button"
          onClick={() => onNavigate("overview")}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-80"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E5DC] bg-[#F4F6F0] text-[#1D211D]">
            <Terminal className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold tracking-tight text-[#1D211D]">
            Pi-Memo
          </span>
          <span className="hidden rounded border border-[#E2E5DC] bg-[#F4F6F0] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#5A6158] sm:inline-block">
            labs
          </span>
        </button>

        <nav className="hidden items-center gap-7 md:flex">
          <button
            type="button"
            onClick={() => onNavigate("overview", "hero")}
            className={`font-mono text-xs uppercase tracking-[0.12em] transition-colors ${
              activeView === "overview"
                ? "font-semibold text-[#1D211D]"
                : "text-[#5A6158] hover:text-[#1D211D]"
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => onNavigate("overview", "architecture")}
            className="font-mono text-xs uppercase tracking-[0.12em] text-[#5A6158] transition-colors hover:text-[#1D211D]"
          >
            Architecture
          </button>
          <button
            type="button"
            onClick={() => onNavigate("overview", "benchmarks")}
            className="font-mono text-xs uppercase tracking-[0.12em] text-[#5A6158] transition-colors hover:text-[#1D211D]"
          >
            Benchmarks
          </button>
          <button
            type="button"
            onClick={() => onNavigate("playground")}
            className={`font-mono text-xs uppercase tracking-[0.12em] transition-colors ${
              activeView === "playground"
                ? "font-semibold text-[#1D211D]"
                : "text-[#5A6158] hover:text-[#1D211D]"
            }`}
          >
            Playground
          </button>
        </nav>

        <div className="flex items-center gap-3">
          <a
            href="https://github.com/Balajinelakurthi07/Pi_memo"
            target="_blank"
            rel="noreferrer"
            aria-label="Pi-Memo GitHub Repository"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E2E5DC] text-[#5A6158] transition-colors hover:border-[#1D211D] hover:text-[#1D211D]"
          >
            <Github className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={() => onNavigate("playground")}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1D211D] px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-white transition-colors hover:bg-[#2F5E41]"
          >
            <span>Launch Playground</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
