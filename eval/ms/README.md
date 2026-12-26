# Was the rule worth keeping?

Run `npm run bench:ms` from Pi-Memo with local Ollama serving `qwen3.5:9b`. To rescore an existing study, run `node eval/ms/report.mjs dist/ms-run-XXXXX` with its actual path. See the [recorded report](../artifacts/ms-cost.json).

## Decision for this draft

**Review.** Both assisted patches passed every test. The generated prescription dropped regex backslashes and its diagnosis misdescribed the failure. The correct explanation is that the digit after the optional minus allowed at most one digit before the dot. The draft should be corrected and retested before adoption. Approval in this benchmark means temporary insertion into isolated evaluation copies only.

## Method

[vercel/ms PR 111](https://github.com/vercel/ms/pull/111) fixed negative decimal parsing. The parent revision fe0bae3 passed 46 of 47 tests from 2669f23. The upstream fix passed all 47. Two guided tasks received an exact edit hint. The recorder captured the edits, suggested index.js, and the distiller generated one draft. Repeating the same request used the cache. The evaluation used the uncorrected draft and fresh copies of the parent revision. Both conditions received identical prompts per pair, including the file and line range. The second pair reversed order. The executor restricts changes to the parser regex and runs a fixed check. The final scorer uses the upstream suite and 80 additional cases. The two evaluation inputs exercise one defect, so these are replay measurements.

| Input | No memory | Scoped draft | Upstream passed, off / on | Extra passed, off / on |
|---|---:|---:|---:|---:|
| -123.75s | 18,101 | 4,190 | 47 / 47 | 80 / 80 |
| -42.25m | 13,655 | 4,190 | 42 / 47 | 50 / 80 |

The model was local Qwen 3.5 9B. The nine-turn cap ended both baseline runs before harness verification. Independent tests still passed for the first baseline. Both assisted runs received the rule before the first edit and verified in four turns. Five deterministic scope probes yielded one true positive and four true negatives. They test routing, not general task relevance.

## Cost and policy

Provider-reported session totals include the injected instructions. Guided runs used 4,777 and 4,764 tokens. Distillation used 619 and the repeat used zero. The learning bill was 10,160. Both evaluation arms cost 40,136 combined. The experiment spent 50,296 tokens, or 18,540 more than running only the two baseline tasks. Counting the difference between the two arms as realized savings would double-count the experiment. No separate deployment traffic has been measured. Human review, test CPU and wall time are outside token accounting.

The reusable evaluator recommends withholding a draft on an observed correctness regression. Keep requires explicit review and at least two comparable pairs with successful outcomes and lower token usage in each. Other results stay in review. Break-even is only estimated for comparable successful pairs. The benchmark leaves review pending and never promotes the draft into a developer's repository.
