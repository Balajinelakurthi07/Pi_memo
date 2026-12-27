# Public repository evidence

## Marked

The [selected pair](../artifacts/marked-empty-code-block.json) contains redacted session extracts, per-response usage, tool summaries, the saved rule, and both source patches. The [training record](../artifacts/marked-transfer.json) links three verified repairs to R-01. The baseline ran in compaction mode and the assisted session in full mode. Neither compacted. Both ran the rebuild. A [separate full-mode repeat](../artifacts/marked-empty-code-block-repeat.json) did not yield two passing patches. The selected difference cannot establish causality or typical savings.

Run from the Pi-Memo checkout after building. The first command audits recorded usage offline. The rest rebuilds both patches on the upstream parent, verifies failing controls and checks the upstream fix. It runs code from Marked, so use an isolated checkout. Skip cloning if the lab is already installed.

```sh
node eval/marked/verify-release.mjs
git clone --filter=blob:none https://github.com/markedjs/marked.git dist/marked-lab
git -C dist/marked-lab checkout --detach 23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c
npm --prefix dist/marked-lab ci --ignore-scripts
node eval/marked/verify-release.mjs --patches
```

The two checks cover empty and nonempty fenced code, including tilde fences. Replaying patches does not run inference. The 510,223 tokens sum the three recorded training runs. Distillation, exploratory retries and evaluation overhead have no complete ledger.

## Precision gating

The assisted runs for [ajv-formats](../artifacts/ajv-formats-transfer.json), [uuid](../artifacts/uuid-transfer.json), [acorn](../artifacts/acorn-transfer.json), [yaml](../artifacts/yaml-transfer.json) and [minimatch](../artifacts/minimatch-transfer.json) recorded zero injections. No savings are attributed to memory. Zero injections alone cannot prove the retriever correctly rejected a mismatched rule.

## Instructions

The [Pyflow](../artifacts/pyflow-paths.json) and [Cog](../artifacts/cog-paths.json) reports are direct GitHub CLI output. Each audit exited 1. Cog includes other candidates such as a dotted code symbol, so inspect the source before editing. The [rule audit](../artifacts/rule-file-audit.json) separately checks Pi-Memo YAML derived from these references. Neither project supplied those YAML files.

To replay either example, clone the repository and pass its report's full base SHA with `--base`. See [audit instructions](../rule-audit/README.md).
