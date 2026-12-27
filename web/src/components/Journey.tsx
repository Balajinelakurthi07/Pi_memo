import { useState, useEffect, useRef } from "react";
import { History, FileSearch, Check } from "lucide-react";
const stories = [
  {
    title: "Learn a rule",
    repo: "markedjs/marked",
    steps: ["Capture", "Distill", "Retrieve", "Verify"],
    left: ["c06a55b", "98ebb9f", "78d948c"],
    middle: ["R-01 · Before tests", "npm run build:esbuild"],
    right: ["New task · #4073", "R-01 on turn 1", "Both checks passed"],
    copy: [
      "Three repairs shared a rebuild step.",
      "Pi-Memo drafts a rule for review.",
      "The script still matches on a new task.",
      "Both runs passed. The assisted run used 44.8% fewer tokens.",
    ],
    link: "#memory",
    action: "See the token race",
  },
  {
    title: "Audit instructions",
    repo: "ZJU-PL/pyflow",
    steps: ["Read", "Check", "Suggest", "Review"],
    left: ["AGENTS.md · L28", "pytest tests/ifds", "Git · 0128cfd"],
    middle: ["11 paths checked", "tests/ifds missing"],
    right: ["tests/analysis/ifds", "tests/checker/ifds", "src/pyflow/analysis/ifds"],
    copy: [
      "The instructions point to tests/ifds.",
      "That directory is missing at this commit.",
      "Three paths share the name ifds.",
      "Exit 1 flags the path for review. No automatic edits.",
    ],
    link: "#audit",
    action: "Explore the audit",
  },
];
function Beam({ reverse }: { reverse: boolean }) {
  return (
    <svg className="beam" viewBox="0 0 120 150" preserveAspectRatio="none" aria-hidden="true">
      {[23, 75, 127].map((y, i) => (
        <g key={y}>
          {[false, true].map((on) => (
            <path
              key={String(on)}
              className={on ? "pulse" : ""}
              style={{ animationDelay: i * 0.22 + "s" }}
              d={
                reverse
                  ? "M0 75 C60 75 60 " + y + " 120 " + y
                  : "M0 " + y + " C60 " + y + " 60 75 120 75"
              }
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
export function Journey() {
  const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(reduced ? 3 : 0);
  const holdUntilRef = useRef(0);

  useEffect(() => {
    if (reduced) return;
    const isFinal = step === 3;
    const delay = isFinal ? 4600 : 2800;
    const timer = setTimeout(() => {
      if (Date.now() < holdUntilRef.current) return;
      if (isFinal) {
        setStep(0);
        setIndex((i) => (i + 1) % stories.length);
      } else {
        setStep((s) => s + 1);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [index, step, reduced]);

  // Resume automatically after manual click inactivity
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => {
      if (holdUntilRef.current && Date.now() >= holdUntilRef.current) {
        holdUntilRef.current = 0;
        setStep((s) => (s + 1) % 4);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [reduced]);

  const story = stories[index];
  return (
    <>
      <div className="choices" role="group" aria-label="Product walkthrough">
        {stories.map((s, i) => (
          <button
            key={s.title}
            aria-pressed={index === i}
            onClick={() => {
              holdUntilRef.current = Date.now() + 6000;
              setIndex(i);
              setStep(0);
            }}
          >
            {i ? <FileSearch /> : <History />}
            {s.title}
          </button>
        ))}
      </div>
      <div className="stage forest">
        <div className="toolbar">
          <code>
            <i /> {story.repo} · {index ? "gh pi-memo" : "Memory harness"}
          </code>
          <span className="liveTag">Live walkthrough</span>
        </div>
        <div className={"flow " + (!reduced ? "running" : "")} key={index}>
          <div className={step === 0 ? "lit" : ""}>
            <small>{index ? "Instruction" : "Verified repairs"}</small>
            {story.left.map((a) => (
              <code key={a}>
                {!index && <Check />}
                {a}
              </code>
            ))}
          </div>
          <Beam reverse={false} />
          <div className={step === 1 ? "lit" : ""}>
            <small>{index ? "Git tree" : "Approved rule"}</small>
            <strong>{story.middle[0]}</strong>
            <code className={index ? "coral" : ""}>{story.middle[1]}</code>
          </div>
          <Beam reverse={true} />
          <div className={step >= 2 ? "lit" : ""}>
            <small>{index ? "Candidates" : "Next session"}</small>
            {story.right.map((a) => (
              <code key={a}>{a}</code>
            ))}
          </div>
        </div>
        <div className="rail">
          {story.steps.map((s, i) => (
            <button
              key={s}
              aria-current={i === step ? "step" : undefined}
              onClick={() => {
                holdUntilRef.current = Date.now() + 6000;
                setStep(i);
              }}
            >
              0{i + 1} {s}
            </button>
          ))}
        </div>
        <div className="summary">
          <span key={index + "-" + step}>{story.copy[step]}</span>
          <a href={story.link}>{story.action} ↓</a>
        </div>
      </div>
    </>
  );
}
