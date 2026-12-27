# Rules audit on public repositories

- Pyflow's IFDS test instruction references `tests/ifds`. The audit flagged
  the path and found `tests/analysis/ifds` as a candidate. [Pinned instructions](https://github.com/ZJU-PL/pyflow/blob/0128cfd98dccabf86b82d37e0ca956e1ed8852ba/AGENTS.md#L28)
- Cog's predictor guidance references `python/cog/base_predictor.py`.
  The audit flagged the path and found `python/cog/predictor.py` as a
  candidate. [Pinned instructions](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/AGENTS.md#L317)

The runner reads the public Markdown at each commit. It makes a temporary
Pi-Memo YAML file with the documented path and a candidate path, then
checks that the native instruction audit and the imported rule audit agree
about the missing dependency. The YAML files are audit inputs derived
from upstream Markdown. The original files remain in each Git checkout.
A suggested replacement needs maintainer review.

```sh
mkdir -p dist/audit-repos
git clone https://github.com/ZJU-PL/pyflow.git dist/audit-repos/pyflow
git clone https://github.com/replicate/cog.git dist/audit-repos/cog
git -C dist/audit-repos/pyflow checkout --detach 0128cfd98dccabf86b82d37e0ca956e1ed8852ba
git -C dist/audit-repos/cog checkout --detach ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2
npm run build
node eval/rule-audit/run.mjs dist/audit-repos
```

Use `node --env-file=.env eval/rule-audit/run.mjs dist/audit-repos --nim`
to request the optional NVIDIA NIM maintainer summary using the project
credential. The deterministic audit decides what to flag. The
[recorded run](../artifacts/rule-file-audit.json) includes both checks and
the model's unedited summary. The Git trees establish that the old paths
are absent at these revisions. The model's description of them as removed
does not establish when or how the files changed.

## Audit a shell script

```sh
gh pi-memo --dir /path/to/checkout --shell-file agent.sh --base HEAD --json
```

The extension reads the committed script and passes it to the host's
`/bin/sh -n`. This checks syntax compatibility with the host parser.
The script itself does not run.

- Cog's POSIX `tools/install.sh` passed on the pinned checkout. [Upstream script](https://github.com/replicate/cog/blob/ee8ae12ccf7dc01ae7b9106ff2b85af454e261a2/tools/install.sh) · [Audit output](../artifacts/cog-shell-audit.json)
- Meefik's `agent.sh` targets BusyBox ash. The macOS `/bin/sh` parser rejected the file near line 510. This identifies a host compatibility difference. Use BusyBox ash to decide validity for the intended runtime. [Upstream script](https://github.com/meefik/agent.sh/blob/ae78802505da2c5be6f8e4a172a9f018beeb054f/agent.sh) · [Audit output](../artifacts/agent-shell-audit.json)

## Chrome parity check

Use the clean, pinned checkouts above. This optional integration test launches the unpacked extension in Chromium and compares every rendered finding with the saved GitHub CLI output. Playwright stays outside the runtime dependencies.

```sh
npm run build:chrome
npm install --prefix dist/release-tools playwright
dist/release-tools/node_modules/.bin/playwright install chromium
node eval/rule-audit/chrome.mjs
```

## Agent integrations

Prerequisites are Git, Node 22.18+, GitHub CLI and the two pinned checkouts above. Use a clean Pi-Memo clone. The test reads both checkouts and restores the original Marked rule into a temporary archive of the actual parent commit. No provider calls are made.

```sh
npm ci && npm run build
npm --prefix adapters/agent ci
npm --prefix adapters/agent run build
git clone --filter=blob:none https://github.com/markedjs/marked.git dist/marked-lab
node adapters/agent/test-public.mjs
```

To test the published build after global installation, run `PI_AGENT_BIN="$(command -v pi-memo-agent)" node adapters/agent/test-public.mjs`. The test uses an isolated GitHub CLI data directory, starts a real SDK stdio client, asserts both warning and blocking modes in the Action entry point, and compares results with the saved Git trees. [Hosted checks](https://github.com/Balajinelakurthi07/Pi_memo/actions/workflows/public-audits.yml) exercise the composite wrapper.

The recorded Cog count includes four candidates for review. A dotted code symbol and generated paths can resemble stale references. No replacement is applied automatically.
