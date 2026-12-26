# date-fns issue #4665: French era round trip

Public report: https://github.com/date-fns/date-fns/issues/4665

Pinned upstream commit: `a9739fb3e5384a810e90d7376446f6d84ecc5029`.
The repair is in the isolated `dist/date-fns-lab` checkout. Apply
`eval/date-fns/issue-4665.patch` to the pinned commit to reproduce it.

## Reproduction and repair

The French formatter emits `2024-01-15 ap. J.-C` for `yyyy-MM-dd GGG`.
At the pinned commit, parsing that string returns `Invalid Date`.
The French era matcher omits the space in the emitted abbreviation.
The patch accepts the formatter's BC and AD spellings while retaining
previously accepted spellings. It adds regression tests for `G`, `GG`,
and `GGG` on BC and AD dates.

| Check | Pinned commit | Patched checkout |
| --- | --- | --- |
| French AD round trip | Invalid Date | valid |
| French BC and AD, widths G/GG/GGG | not run | 6 of 6 valid |
| Older spellings `ap.J-C`, `apr.J-C`, `av.J-C` | not run | 3 of 3 valid |
| `fr-CA` and `fr-CH` AD round trip | not run | 2 of 2 valid |

These checks executed source TypeScript with `node --import tsx`; the full
upstream Vitest suite was not run because this isolated checkout has no
dependencies installed. The added upstream regression tests have not been
verified by Vitest yet. This is a local solution to a published issue, not
an upstream merged fix. It is also not evidence of Pi-Memo learning or a
token saving; those require a separate controlled run on distinct issues.
