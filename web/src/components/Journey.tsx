import { useEffect, useState } from "react";
import { ArrowDown, FileSearch, History, Pause, Play, RotateCcw } from "lucide-react";

const stories = [
  {
    title: "Learn a rule",
    repo: "markedjs/marked",
    link: "#transfer",
    action: "Compare the two runs",
    frames: [
      [
        "Capture",
        "Why is the test still failing?",
        "Marked tests import a compiled bundle. Editing TypeScript can leave tests running old code.",
        "src/Renderer.ts",
        "→  lib/marked.esm.js",
      ],
      [
        "Distill",
        "Three fixes share one step",
        "Across three passing repairs, Pi-Memo found the rebuild command and saved a rule with its script fingerprint.",
        "R-01  ·  rebuild before tests",
        "$ npm run build:esbuild",
      ],
      [
        "Retrieve",
        "A new bug, the same build step",
        "On an empty code block bug, the script still matched. The agent received R-01 before its first response.",
        "package.json  ·  script matched",
        "✓  Turn 1   + R-01",
      ],
      [
        "Verify",
        "Both patches passed",
        "The assisted run used 41,130 fewer tokens in this pair. Training costs and the limits of the comparison are below.",
        "Without rule   91,847 tokens",
        "With R-01      50,717 tokens",
      ],
    ],
  },
  {
    title: "Audit instructions",
    repo: "ZJU-PL/pyflow",
    link: "#audit",
    action: "Inspect the findings",
    frames: [
      [
        "Read",
        "Start with existing instructions",
        "Pyflow’s AGENTS.md sent developers to a test directory. The same instruction could send a coding agent looking there.",
        "AGENTS.md  ·  line 28",
        "tests/ifds",
      ],
      [
        "Check",
        "Look in the Git tree",
        "The CLI checked literal references against the pinned commit. It ran no repository commands from the document.",
        "0128cfd  ·  11 references",
        "×  tests/ifds   missing",
      ],
      [
        "Suggest",
        "Find candidates by path",
        "Three directories shared the name ifds. The checker ranked paths by common segments for a human to review.",
        "tests/analysis/ifds",
        "tests/checker/ifds   + 1 more",
      ],
      [
        "Review",
        "Decide before editing",
        "A missing path can flag a pull request. Inspect the alternatives before updating instructions. The audit never edits your file.",
        "1 missing  ·  exit 1",
        "✓  AGENTS.md unchanged",
      ],
    ],
  },
];

export function Journey() {
  const [story, setStory] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const { frames, title, repo, action, link } = stories[story];
  const [, heading, summary, line, result] = frames[step];
  const last = step === frames.length - 1;
  useEffect(() => {
    if (!playing || last) return;
    const timer = setTimeout(() => setStep((i) => Math.min(i + 1, frames.length - 1)), 5200);
    return () => clearTimeout(timer);
  }, [step, story, playing, last, frames]);
  function select(i: number) {
    setStory(i);
    setStep(0);
    setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  return (
    <div className="journey">
      <div className="routes" role="group" aria-label="Choose a walkthrough">
        {stories.map((item, i) => (
          <button key={item.title} aria-pressed={i === story} onClick={() => select(i)}>
            {i === 0 ? <History size={18} /> : <FileSearch size={18} />}
            {item.title}
          </button>
        ))}
      </div>
      <div className="stage" aria-label={title}>
        <div className="stagebar">
          <span>
            <i /> {repo} · walkthrough
          </span>
          <button
            aria-label={last ? "Replay" : playing ? "Pause" : "Play"}
            onClick={() => {
              if (last) {
                setStep(0);
                setPlaying(true);
              } else setPlaying(!playing);
            }}
          >
            {last ? <RotateCcw size={16} /> : playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
        </div>
        <div className="route" role="group" aria-label="Walkthrough steps">
          {frames.map(([name], i) => (
            <button
              key={name}
              className={i <= step ? "done" : ""}
              aria-current={step === i ? "step" : undefined}
              onClick={() => {
                setPlaying(false);
                setStep(i);
              }}
            >
              <span>{step > i ? "✓" : "0" + (i + 1)}</span>
              {name}
            </button>
          ))}
        </div>
        <div className="frame" key={story + "-" + step}>
          <div>
            <h2>{heading}</h2>
            <p>{summary}</p>
          </div>
          <div className="output">
            <code>{line}</code>
            <code>{result}</code>
          </div>
        </div>
        <div className="stagefoot">
          <a href={link}>
            {action} <ArrowDown size={15} />
          </a>
          <a href="#install">Try it in your repo ↓</a>
        </div>
      </div>
    </div>
  );
}
