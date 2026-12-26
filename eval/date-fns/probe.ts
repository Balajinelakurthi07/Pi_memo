import { format } from "../../dist/date-fns-lab/pkgs/core/src/format/index.ts";
import { parse } from "../../dist/date-fns-lab/pkgs/core/src/parse/index.ts";
import { jaHira } from "../../dist/date-fns-lab/pkgs/core/src/locale/ja-Hira/index.ts";
import { cy } from "../../dist/date-fns-lab/pkgs/core/src/locale/cy/index.ts";
import { fr } from "../../dist/date-fns-lab/pkgs/core/src/locale/fr/index.ts";
import { is } from "../../dist/date-fns-lab/pkgs/core/src/locale/is/index.ts";
import { ptBR } from "../../dist/date-fns-lab/pkgs/core/src/locale/pt-BR/index.ts";
const cases = [
  [4675, jaHira, new Date(-43, 0, 15), "yyyy-MM-dd GGGG"],
  [4674, cy, new Date(-43, 0, 15), "yyyy-MM-dd GGGG"],
  [4665, fr, new Date(2024, 0, 15), "yyyy-MM-dd GGG"],
  [4592, is, new Date(2024, 0, 15), "QQQ"],
  [4591, ptBR, new Date(2019, 1, 11), "EEE"],
] as const;
let failed = false;
for (const [issue, locale, input, pattern] of cases) {
  if (process.argv[2] && Number(process.argv[2]) !== issue) continue;
  const formatted = format(input, pattern, { locale });
  const parsed = parse(formatted, pattern, new Date(2024, 0, 1), { locale });
  if (!Number.isFinite(+parsed) || format(parsed, pattern, { locale }) !== formatted) failed = true;
  console.log(JSON.stringify({issue, locale:locale.code, pattern, formatted, valid:Number.isFinite(+parsed)}));
}
if (failed) process.exitCode = 1;
