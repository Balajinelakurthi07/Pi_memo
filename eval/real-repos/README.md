# Pi-Memo real repository transfer benchmark

This benchmark tests whether an instruction learned from earlier repairs
helps a coding agent on a **different** issue in the same public repository.
It is a local replay of public issue or pull request histories. Nothing is
submitted upstream by the benchmark.

| Repository | Training history | Held-out history | Bug family |
| --- | --- | --- | --- |
| [date-fns](https://github.com/date-fns/date-fns) | [#4675](https://github.com/date-fns/date-fns/issues/4675), [#4674](https://github.com/date-fns/date-fns/issues/4674) | [#4665](https://github.com/date-fns/date-fns/issues/4665) | locale formatter/parser mismatch |
| [validator.js](https://github.com/validatorjs/validator.js) | [#2514](https://github.com/validatorjs/validator.js/pull/2514), [#2512](https://github.com/validatorjs/validator.js/pull/2512) | [#2502](https://github.com/validatorjs/validator.js/pull/2502) | country-specific phone regex |
| [vercel/ms](https://github.com/vercel/ms) | [#111](https://github.com/vercel/ms/pull/111) | [#117](https://github.com/vercel/ms/pull/117) | duration parser regex |

## Valid comparison

Each held-out pair uses the same pinned upstream commit, model, prompt,
turn cap, executor, and fixed check. The sole controlled difference is
whether a reviewed Pi-Memo rule is available in `.pi-memo/rules.md`. The
local model is Ollama `qwen3.5:9b` with digest
`d63f830f28d515fefea546f213fca7a75e9dd5176ef51a6deabc952d1c99a911`.
There is no generation seed, so a single pair has sampling noise. The
source starts from a fresh archive for each arm, or the held-out matcher
is reset to the same original file. The actual agent must edit source;
passing the checker without a source change does not count as a repair.
The runner saves provider-reported token counts and the `rule_injected`
event to show whether retrieval really occurred.

Report quality and cost separately. A failed baseline with a successful
assisted run is an outcome improvement, but its token difference is not a
cost saving for equally successful work. For two passing arms, subtract
assisted tokens from baseline tokens, then include training and distillation
cost when estimating break-even. A positive result in one pair is evidence
for that pair only; it is not a general reduction claim.

The `date-fns` issues are recent public reports and targeted checks; they
are not a substitute for accepted upstream changes. The validator.js and
vercel/ms examples are historical merged fixes, replayed before those
fixes. The model can have general knowledge of these older projects, so
these are controlled replays rather than a blinded prospective study.

Runner details: [date-fns](../date-fns/README.md),
[validator.js](../validator/README.md), [vercel/ms](../ms-distinct/README.md).
