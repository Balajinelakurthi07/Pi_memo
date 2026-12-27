import { execFileSync, spawnSync } from "node:child_process";
import { readRuleFile } from "./memory/rule-file.js";
import { utility } from "./memory/utility.js";
import { auditPaths } from "./memory/path-audit.js";
import { auditInstructions } from "./memory/instructions.js";
import { readScripts, inspectEvidence } from "./memory/script-check.js";
import { parseRulesMarkdown } from "./memory/retriever.js";
import * as fsSync from "node:fs";
import * as path from "node:path";

export interface AuditOptions {
  dir: string;
  paths: boolean;
  instructions?: string;
  shellFile?: string;
  rulesFile?: string;
  base: string;
  json: boolean;
}

export async function checkRules(args: Pick<AuditOptions, "dir" | "rulesFile">) {
  const filename = args.rulesFile ?? path.join(args.dir, ".pi-memo", "rules.md");
  const md = fsSync.readFileSync(filename, "utf8");
  const rules = args.rulesFile
    ? readRuleFile(md, filename)
    : parseRulesMarkdown(md).map((rule) => ({ ...rule, requiredPaths: [] }));
  const scripts = await readScripts(args.dir);
  const checks = await Promise.all(
    rules.map(async (rule) => {
      const { status, missing, changed, withheld, cosmetic, workspace } = await inspectEvidence(
        args.dir,
        rule,
        scripts,
      );
      const missingPaths = rule.requiredPaths.filter(
        (file) => !fsSync.existsSync(path.join(args.dir, file)),
      );
      const u = await utility(args.dir, rule);
      return {
        id: rule.id,
        status: u.status === "retired" ? "retired" : missingPaths.length ? "missing" : status,
        missing: [...missing, ...missingPaths],
        changed,
        withheld: withheld || missingPaths.length > 0 || u.status === "retired",
        cosmetic,
        workspace,
        utility: u,
      };
    }),
  );
  return checks;
}

export async function runAudit(args: AuditOptions) {
  if (args.shellFile) {
    if (args.paths || args.instructions || args.rulesFile) {
      throw Error("--shell-file selects a separate audit mode");
    }
    const file = args.shellFile;
    if (
      !/^[\w.-]+(?:\/[\w.-]+)*\.sh$/.test(file) ||
      file.split("/").some((part) => part === "." || part === "..")
    ) {
      throw Error("Use a repository-relative .sh path");
    }
    const git = (...params: string[]) =>
      execFileSync("git", params, {
        cwd: args.dir,
        encoding: "utf8",
        maxBuffer: 4 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 10000,
      });
    const base = git("rev-parse", "--verify", "--end-of-options", args.base + "^{commit}").trim();
    const entry = git("ls-tree", base, "--", file);
    if (!/^100(?:644|755) blob /m.test(entry)) {
      throw Error("Shell audit requires a regular file tracked at the selected revision");
    }
    const script = git("cat-file", "blob", base + ":" + file);
    const check = spawnSync("/bin/sh", ["-n"], {
      input: script,
      encoding: "utf8",
      env: {},
      timeout: 5000,
    });
    if (check.error) throw check.error;
    const report = {
      base,
      file,
      check: "Host /bin/sh syntax",
      shebang: script.startsWith("#!") ? script.split("\n", 1)[0] : null,
      passed: check.status === 0,
      diagnostic: check.stderr.trim(),
    };
    if (args.json) console.log(JSON.stringify(report, null, 2));
    else console.log(report.passed ? "Shell syntax passed · " + file : report.diagnostic);
    if (!report.passed) process.exitCode = 1;
    return;
  }
  if (args.paths) {
    if (!args.instructions) throw Error("--paths requires --instructions");
    const report = auditPaths(args.dir, args.instructions, args.base);
    const missing = report.items.filter((r) => !r.exists);
    if (args.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log("Tracked paths · " + report.doc + " at " + report.base.slice(0, 10));
      for (const r of missing)
        console.log(
          "L" +
            r.line +
            "  " +
            r.path +
            "  ·  absent" +
            (r.suggestions.length ? "  ·  inspect " + r.suggestions.join(", ") : ""),
        );
      console.log(
        report.items.length +
          " checked · " +
          missing.length +
          " absent from Git. Suggestions require review.",
      );
    }
    if (missing.length) process.exitCode = 1;
    return;
  }
  if (args.instructions) {
    const report = await auditInstructions(args.dir, args.instructions, args.base);
    if (args.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(
        "Instruction audit · " +
          args.instructions +
          " · " +
          report.base.slice(0, 10) +
          " → working tree",
      );
      for (const item of report.items)
        console.log(
          [
            item.line + "  " + item.command,
            item.status,
            ...item.changed,
            ...item.missing,
            ...item.cosmetic,
            ...item.workspace.map((w) => "workspace: " + w),
          ].join("  ·  "),
        );
      if (!report.items.length) console.log("No supported literal npm run references.");
      console.log(
        report.items.length +
          " checked · " +
          report.items.filter((x) => x.withheld).length +
          " require review",
      );
    }
    if (report.items.some((x) => x.withheld)) process.exitCode = 1;
    return;
  }
  {
    const checks = await checkRules(args);
    if (args.json) console.log(JSON.stringify(checks));
    else if (!checks.length) console.log("No rules found.");
    else
      for (const c of checks)
        console.log(
          [
            c.id,
            c.status,
            c.utility.status +
              " · " +
              c.utility.helpful +
              " helpful · " +
              c.utility.harmful +
              " harmful · " +
              c.utility.unknown +
              " unknown",
            ...c.missing,
            ...c.changed,
            ...c.cosmetic,
            ...c.workspace,
          ].join(" · "),
        );
    if (checks.some((c) => c.withheld)) process.exitCode = 1;
    return;
  }
}
