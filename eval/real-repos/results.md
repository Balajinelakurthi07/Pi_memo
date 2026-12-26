# Real repository transfer results

Provider-reported token counts. A saving is reported only when both arms pass the fixed issue check, the source changed, and the rule was injected. Learning cost includes recorded training and distillation tokens. Human review time and test CPU are excluded.

| Repository | Held-out issue | No memory | With memory | Rule delivered | Token delta for passing pair | Learning tokens | Break-even tasks |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| date-fns | [#4665](https://github.com/date-fns/date-fns/issues/4665) | pass, 29714 tokens, suite fail | fail, 30866 tokens, hidden fail, suite fail | yes | — | 42400 | — |
| date-fns | [#4592](https://github.com/date-fns/date-fns/issues/4592) | not run | not run | no | — | 42400 | — |
| date-fns | [#4591](https://github.com/date-fns/date-fns/issues/4591) | not run | not run | no | — | 42400 | — |
| validator.js | [#2502](https://github.com/validatorjs/validator.js/pull/2502) | not run | not run | no | — | 0 | — |
| vercel/ms | [#117](https://github.com/vercel/ms/pull/117) | not run | not run | no | — | 10160 | — |

A passing targeted check does not establish full upstream-suite correctness. A failed assisted arm is evidence to review or retire the rule. These are exploratory paired runs, not a statistical estimate. See [method](README.md) and the runner README files for pinned revisions and exact checks.
