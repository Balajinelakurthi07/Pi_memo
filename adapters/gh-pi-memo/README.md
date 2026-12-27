# Pi-Memo audit for GitHub CLI

From the Pi-Memo checkout, run:

```sh
npm run build
npm link
(cd adapters/gh-pi-memo && gh extension install .)
gh pi-memo --dir /path/to/repo --rules /path/to/rules.yaml --json
```

The extension also accepts Pi-Memo Markdown through `--rules rules.md`.
Use `--instructions AGENTS.md --paths --base HEAD` to audit paths in a
committed instruction file. Use `--shell-file agent.sh --base HEAD` to check
compatibility with the host POSIX shell parser. See the root README for exit codes and YAML fields.

An authenticated GitHub CLI can install the local extension with
`gh extension install .`. For offline use on macOS or Linux, its local
extension can be linked into the GitHub CLI data directory:

```sh
extension_dir="${XDG_DATA_HOME:-$HOME/.local/share}/gh/extensions"
mkdir -p "$extension_dir"
ln -s "$PWD/adapters/gh-pi-memo" "$extension_dir/gh-pi-memo"
```
