import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync } from "node:fs";
import { runAudit } from "../../src/audit.ts";

function installGh() {
  if (process.platform === "win32") throw Error("Use pi-memo-agent audit on Windows.");
  const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  const folder = join(data, "gh/extensions/gh-pi-memo");
  mkdirSync(folder, { recursive: true });
  // A self-contained copy keeps working after npx clears its cache.
  const destination = join(folder, "gh-pi-memo");
  writeFileSync(destination, readFileSync(__filename), { mode: 0o755, flag: "wx" });
  console.log("Installed " + destination + ". Run gh pi-memo --instructions AGENTS.md --paths --json");
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = __filename.endsWith("/gh-pi-memo") ? "audit" : argv.shift();
  if (!cmd || ["help", "--help", "-h"].includes(cmd) || argv.includes("--help")) {
    console.log(`pi-memo-agent audit [--dir .] [--instructions AGENTS.md --paths | --rules rules.yaml | --shell-file agent.sh] [--base HEAD] [--json]
pi-memo-agent mcp [--dir .]
pi-memo-agent install-gh`);
    return;
  }
  if (cmd === "install-gh") return installGh();
  if (!["audit", "mcp"].includes(cmd)) throw Error("Expected audit, mcp or install-gh");
  const string = { type: "string" };
  const { values: v } = parseArgs({
    args: argv,
    options: {
      dir: string,
      ...(cmd === "audit"
        ? {
            instructions: string,
            rules: string,
            "shell-file": string,
            base: string,
            paths: { type: "boolean" },
            json: { type: "boolean" },
          }
        : {}),
    },
  });
  const dir = realpathSync(v.dir ?? ".");
  if (cmd === "mcp") return (await import("./server.mjs")).serve(dir);
  if (
    [v.instructions, v.rules, v["shell-file"]].filter((x) => x !== undefined).length > 1 ||
    (v.paths && (v.rules || v["shell-file"]))
  )
    throw Error("Choose one audit mode");
  const auto = !v.instructions && !v.rules && !v["shell-file"];
  const instructions = auto
    ? ["AGENTS.md", "CLAUDE.md"].find((f) => existsSync(join(dir, f)))
    : v.instructions;
  await runAudit({
    dir,
    instructions,
    paths: Boolean(v.paths || (auto && instructions)),
    base: v.base ?? "HEAD",
    rulesFile: v.rules ? resolve(v.rules) : undefined,
    shellFile: v["shell-file"],
    json: !!v.json,
  });
}
main().catch((e) => {
  console.error("Pi-Memo:", e.message);
  process.exitCode = 2;
});
