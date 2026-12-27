import { useState } from "react";
import { Check, Copy } from "lucide-react";
const pkg = "https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0";
const run = "npx -y " + pkg;
const clients = [
  [
    "Harness",
    "From a Pi-Memo checkout, install and build the full agent.",
    "npm ci && npm run build && npm link",
    "Set a provider key and run pi-memo in a trusted checkout. See the harness guide for a complete example.",
  ],
  [
    "Terminal",
    "Check AGENTS.md or CLAUDE.md at HEAD once. No model key required.",
    run + " audit",
    "Exit 1 means missing paths. Review candidates before editing.",
  ],
  [
    "Claude Code",
    "Install the slash command from our GitHub marketplace.",
    "claude plugin install pi-memo --marketplace Balajinelakurthi07/Pi_memo",
    "Restart Claude Code, then enter the slash command.",
  ],
  [
    "Codex",
    "Add the read-only MCP server. This registers the current folder globally for this server name.",
    "codex mcp add pi-memo -- " + run + ' mcp --dir "$PWD"',
    "Restart Codex. Ask it to call audit_instructions for AGENTS.md.",
  ],
  [
    "GitHub CLI",
    "With GitHub CLI installed on macOS or Linux, run this once.",
    run + " install-gh",
    "Then run this from a Git checkout.",
  ],
  [
    "MCP",
    "Start the stdio server from a compatible client in the repository.",
    run + " mcp",
    "Use audit_instructions, validate_rules or retrieve_rules. Clients decide when to call each tool.",
  ],
  [
    "GitHub Action",
    "Add after checkout and Node 24 setup in your workflow.",
    "- uses: Balajinelakurthi07/Pi_memo@v1\n  with:\n    instructions: AGENTS.md\n    fail-on-missing: 'false'",
    "Start with warnings. Set fail-on-missing to true to block the workflow.",
  ],
  [
    "Chrome",
    "From a built Pi-Memo checkout, package the local extension.",
    "npm run build:chrome",
    "In chrome://extensions enable Developer mode and load dist/chrome unpacked.",
  ],
];
export function Command({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="command">
      <code>{text}</code>
      <button
        aria-label="Copy command"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus("Copied");
          } catch {
            setStatus("Select text");
          }
          setTimeout(() => setStatus(""), 2000);
        }}
      >
        {status ? (
          <span role="status">
            {status === "Copied" && <Check size={16} />}
            {status}
          </span>
        ) : (
          <Copy size={17} />
        )}
      </button>
    </div>
  );
}
export function Install() {
  const [selected, set] = useState(4);
  const [name, description, cmd, next] = clients[selected];
  return (
    <section id="try-it" className="wrap chapter tryit">
      <small>Chapter 05 &nbsp; / &nbsp; Try it yourself</small>
      <h2>Start with one command</h2>
      <p>Node.js 22.18+ and Git. Pick a surface to copy the exact command.</p>
      <div className="paper tryitPanel">
        <div className="clients tryitTabs" role="group" aria-label="Choose your integration">
          {clients.map(([label], i) => (
            <button key={label} aria-pressed={selected === i} onClick={() => set(i)}>
              {label}
            </button>
          ))}
        </div>
        <div key={name} className="installpanel">
          <p className="tryitDesc">{description}</p>
          <Command text={cmd} />
          <p className="tryitNext">{next}</p>
          {name === "GitHub CLI" && <Command text="gh pi-memo --instructions AGENTS.md --paths --json" />}
          {name === "Claude Code" && <Command text="/pi-memo:audit-rules AGENTS.md" />}
        </div>
        <a
          className="tryitLink"
          href={
            "https://github.com/Balajinelakurthi07/Pi_memo#" +
            (name === "Harness" ? "run-the-memory-harness" : "integrations")
          }
        >
          Setup details and permissions ↗
        </a>
      </div>
    </section>
  );
}
