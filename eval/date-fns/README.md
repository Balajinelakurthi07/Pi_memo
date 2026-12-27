# Rule transfer across published date-fns issues

From the Pi-Memo root, build with `npm run build` and configure an NVIDIA NIM credential in `.env` as `OPENAI_API_KEY`. Clone date-fns under `dist/date-fns-lab` and check out `a9739fb3e5384a810e90d7376446f6d84ecc5029`. Run `node --import tsx eval/date-fns/probe.ts` to reproduce the five invalid round trips. The probe exits 1 on the buggy revision.

Use the command below to create an isolated study. Japanese and Welsh are training tasks. French is the default holdout. Set `PI_MEMO_ALL=1` to add Icelandic and Brazilian Portuguese. The runner keeps successful training patches in place, resets each held-out matcher between its two arms, and alternates the order. Candidate generation requires two verified recoveries. Human review is represented by the explicitly authored general rule in the runner. Both arms get the same task, tool access and check. Checks cover the published sample and the successful training examples. They are targeted tests and do not provide full upstream-suite coverage.

## NVIDIA NIM replay

```sh
OPENAI_COMPAT_BASE_URL=https://integrate.api.nvidia.com/v1 \
PI_MEMO_NIM_THINKING=off node --env-file=.env eval/date-fns/run.mjs
```

The runner calls `nvidia/nemotron-3.5-lightning-30b-a3b` with a 20-turn
cap and writes provider totals and events under `dist/`. Save the study
path for independent rescoring.
