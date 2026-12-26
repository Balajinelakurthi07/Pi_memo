import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { resolve } from "node:path";
const lab = resolve("dist/ms-lab");
const study = mkdtempSync(resolve("dist/ms-run-"));
console.log("Study directory", study);
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
if (!existsSync(lab))
  run("git", "clone", "https://github.com/vercel/ms.git", lab);
if (!existsSync("eval/ms/node_modules/mocha/bin/mocha.js"))
  run("npm", "ci", "--ignore-scripts", "--prefix", "eval/ms");
for (const phase of ["repro", "train", "evaluate", "reverse"])
  run(process.execPath, "eval/ms/run.mjs", phase, lab, study);
run(process.execPath, "eval/ms/report.mjs", study);
