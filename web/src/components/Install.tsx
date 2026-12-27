import { useState } from "react";
import { Check, Copy } from "lucide-react";
const pkg = "https://codeload.github.com/Balajinelakurthi07/Pi_memo/tar.gz/agent-v1.0.0";
const run = "npx -y " + pkg;
const clients = [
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
    "Restart Claude Code, then enter /pi-memo:audit-rules AGENTS.md.",
  ],
  [
    "Codex",
    "Add the read-only MCP server. This registers the current folder globally for this server name.",
    "codex mcp add pi-memo -- " + run + ' mcp --dir "$PWD"',
    "Restart Codex. Ask it to call audit_instructions for AGENTS.md.",
  ],
  [
    "GitHub CLI",
    "Install a standalone gh extension on macOS or Linux.",
    run + " install-gh",
    "Then run gh pi-memo --instructions AGENTS.md --paths --json.",
  ],
  [
    "MCP",
    "Start the stdio server from a compatible client in the repository.",
    run + " mcp",
    "Use audit_instructions, validate_rules or retrieve_rules. Clients decide when to call each tool.",
  ],
  [
    "GitHub Action",
    "Add after checkout and Node setup in your workflow.",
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
  const [selected, set] = useState(0);
  const [name, description, cmd, next] = clients[selected];
  return (
    <section id="install" className="wrap">
      <small>Quick start · Node 22.18+ and Git</small>
      <h2>Keep your coding agent.</h2>
      <div className="clients" role="group" aria-label="Choose your integration">
        {clients.map(([label], i) => (
          <button key={label} aria-pressed={selected === i} onClick={() => set(i)}>
            {label}
          </button>
        ))}
      </div>
      <div key={name} className="installpanel">
        <p>{description}</p>
        <Command text={cmd} />
        <p>{next}</p>
      </div>
      <a href="https://github.com/Balajinelakurthi07/Pi_memo#integrations">
        Setup details and permissions ↗
      </a>
    </section>
  );
}
