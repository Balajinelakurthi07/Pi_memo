# validator.js distinct locale repair study

This study replays three independently merged upstream fixes to
`isMobilePhone`: [Cyprus #2514](https://github.com/validatorjs/validator.js/pull/2514),
[Angola #2512](https://github.com/validatorjs/validator.js/pull/2512), and
[Oman #2502](https://github.com/validatorjs/validator.js/pull/2502).
It starts at parent commit `a18d57d9139d2c8952d2f8316a03a6f54b7fa714`, before all three fixes.
The first two are training tasks; Oman is a distinct held-out locale fix.

Run `node eval/validator/run.mjs` from Pi-Memo root with `dist/validator-lab`
cloned from upstream, `npm run build` complete, and local Ollama serving
`qwen3.5:9b`. The script stores full outcomes, token totals, events, and
source changes under a new `dist/validator-study-*` folder. It runs the
same held-out prompt in fresh baseline and memory copies, with the model,
tool limits, and check held constant.

The probe is a targeted source-level check of the three reported examples,
not the full upstream suite. Training tasks are accepted only if Pi-Memo
reports verification, the independent probe passes, and the episode contains
a resolved failure-to-recovery transition. Training prompts run the check
before editing so the recorder can observe that transition. All attempts,
including rejected ones, count toward the learning cost. The reviewed rule
is authored in the runner after verified training; it is not an untouched
output of the automatic distiller. Count the two training sessions when
computing total costs.
