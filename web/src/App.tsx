import { useLayoutEffect } from "react";
import { ArrowUpRight, Terminal, ArrowUp, ShieldCheck } from "lucide-react";
import { Journey } from "./components/Journey";
import { Install } from "./components/Install";
import { Studio } from "./components/Studio";
import { TokenRace, Fingerprint, Audit, Boundaries, repo } from "./components/Chapters";

export default function App() {
  useLayoutEffect(() => {
    const watch = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            watch.unobserve(entry.target);
          }
      },
      { threshold: 0.15 },
    );
    document.querySelectorAll("#audit,.bento .paper").forEach((el) => watch.observe(el));
    const id = location.hash.slice(1);
    if (id && !id.startsWith("studio="))
      document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
    return () => watch.disconnect();
  }, []);
  if (location.hash.startsWith("#studio=")) return <Studio />;
  return (
    <div className="release" id="top">
      <header>
        <div className="wrap">
          <a className="brand" href="#top">
            <Terminal size={22} />
            Pi-Memo
          </a>
          <nav>
            <a href="#memory">Harness</a>
            <a href="#lock">Rule checks</a>
            <a href="#audit">Audits</a>
            <a href="#gates">Guards</a>
            <a href="#try-it">Try it</a>
          </nav>
          <div className="links">
            <a href={repo}>
              GitHub <ArrowUpRight size={16} />
            </a>
            <a className="primary" href="#try-it">
              Try it out
            </a>
          </div>
        </div>
      </header>
      <main>
        <div className="intro">
          <div className="wrap hero">
            <small>Repository memory for coding agents</small>
            <h1>
              Learn from fixes. <em>Catch stale rules.</em>
            </h1>
            <p>
              The harness turns repeated fixes into reusable rules. The standalone CLI checks for broken
              paths in your agent’s instructions.
            </p>
            <Journey />
            <div className="strip">
              <a href="#transfer">
                <b>44.8% fewer tokens</b>One Marked comparison · 5 fewer turns
              </a>
              <a href="#audit">
                <b>2 repositories audited</b>Pyflow and Cog · 5 paths to review
              </a>
              <a href="#try-it">
                <b>
                  <ShieldCheck size={20} /> No model key
                </b>
                Run the standalone audit locally
              </a>
            </div>
          </div>
        </div>
        <TokenRace />
        <Fingerprint />
        <Audit />
        <div id="gates" className="wrap bento">
          <Boundaries />
        </div>
        <Install />
      </main>
      <footer>
        <div className="wrap">
          <a className="brand" href="#top">
            <Terminal size={21} />
            Pi-Memo
          </a>
          <a href={repo + "#architecture"}>Architecture ↗</a>
          <a href={repo + "/blob/main/eval/real-repos/results.md"}>Evidence ↗</a>
          <a href={repo + "#run-the-memory-harness"}>Harness guide ↗</a>
          <a href="#top">
            Top <ArrowUp size={15} />
          </a>
        </div>
      </footer>
    </div>
  );
}
