# Pi-Memo Agent

Read-only CLI and MCP tools for existing coding agents. Requires Git and Node.js 22.18+.
The executable bundles the checks and MCP transport. It does not require a model or a provider key.

- `pi-memo-agent audit --instructions AGENTS.md --paths --json` checks committed paths.
- `pi-memo-agent audit --rules rules.yaml --json` checks explicit Pi-Memo rule dependencies.
- `pi-memo-agent mcp --dir /absolute/checkout` serves audit_instructions, validate_rules and retrieve_rules over stdio.
- `pi-memo-agent install-gh` installs a standalone gh extension on macOS or Linux.

[Source, tests and full harness](https://github.com/Balajinelakurthi07/Pi_memo)
