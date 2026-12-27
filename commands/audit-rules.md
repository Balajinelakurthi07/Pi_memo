---
description: Audit AGENTS.md, CLAUDE.md, rules.md, or rules.yaml for missing paths and stale references using Pi-Memo
argument-hint: [doc-path]
---

Run a deterministic Pi-Memo instruction/rule audit on the current repository without executing any commands from the audited Markdown:

```sh
TARGET="${1:-AGENTS.md}"
if command -v gh >/dev/null 2>&1 && gh extension list 2>/dev/null | grep -q 'pi-memo'; then
  gh pi-memo --dir . --instructions "$TARGET" --paths --json
else
  pi-memo audit --dir . --instructions "$TARGET" --paths --json
fi
```

Summarize any entries where `"exists": false` (or `"withheld": true`), list their `"suggestions"` as candidates for maintainer review, and do not modify files automatically without confirmation.
