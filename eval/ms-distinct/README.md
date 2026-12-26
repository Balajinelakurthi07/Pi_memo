# vercel/ms distinct-issue transfer

Training evidence comes from [PR #111](https://github.com/vercel/ms/pull/111),
recorded in `eval/ms/README.md` and `dist/ms-cost`. The held-out task is
[PR #117](https://github.com/vercel/ms/pull/117), a later regression where
`10-.5` was accepted as a duration. The two PRs address different inputs;
the held-out code starts at `d95e17fd75a93708c8a3daf5bb07bf649cd5931c`,
after #111 and before #117.

Run `node eval/ms-distinct/run.mjs` with the local `dist/ms-lab` clone and
Ollama `qwen3.5:9b`. The runner creates two pristine copies, runs the same
prompt and checks, and changes only the presence of a reviewed rule from
the earlier issue. It records token costs, rule delivery, independent
regression results, and the full upstream test suite. The rule is reviewed
and generalized by a human; the raw #111 draft was unsuitable for #117.
