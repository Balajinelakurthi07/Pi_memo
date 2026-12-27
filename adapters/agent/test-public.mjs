// Run from the repository root. Only the temporary Marked archive is written to.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";

const bin = resolve(process.env.PI_AGENT_BIN || "adapters/agent/cli.cjs");
const scratch = mkdtempSync(join(tmpdir(), "pi-memo-public-"));
const artifact = (name) => JSON.parse(readFileSync("eval/artifacts/" + name + ".json"));
function run(exe, args, status = 0, cwd = process.cwd(), env = {}) {
  const proc = spawnSync(exe, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, XDG_DATA_HOME: scratch, ...env },
  });
  assert.equal(proc.status, status, proc.stderr || proc.stdout || String(proc.error));
  return proc.stdout;
}
async function withClient(root, check) {
  const client = new Client({ name: "pi-memo-public-check", version: "1.0.0" });
  try {
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [bin, "mcp", "--dir", root] }),
    );
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["audit_instructions", "validate_rules", "retrieve_rules"],
    );
    const call = async (name, args = {}, error = false) => {
      const response = await client.callTool({ name, arguments: args });
      assert.equal(!!response.isError, error, response.content[0].text);
      if (!error) return JSON.parse(response.content[0].text);
    };
    await check(call);
  } finally {
    await client.close();
  }
}
try {
  run(process.execPath, [bin, "install-gh"]);
  for (const repo of ["pyflow", "cog"]) {
    const cwd = resolve("dist/audit-repos", repo);
    const expected = artifact(repo + "-paths");
    const args = ["--instructions", "AGENTS.md", "--paths", "--json"];
    assert.deepEqual(JSON.parse(run(process.execPath, [bin, "audit", ...args], 1, cwd)), expected);
    assert.deepEqual(
      JSON.parse(run(process.env.PI_MEMO_AUDIT_GH || "gh", ["pi-memo", ...args], 1, cwd)),
      expected,
    );
    const missing = expected.items.filter((item) => !item.exists);
    await withClient(cwd, async (call) => {
      assert.deepEqual(await call("audit_instructions"), {
        base: expected.base,
        doc: expected.doc,
        checked: expected.items.length,
        missing,
      });
      await call("audit_instructions", { file: "../AGENTS.md" }, true);
      await call("validate_rules", { file: "../other.yaml" }, true);
    });
    for (const fail of ["true", "false"]) {
      const output = join(scratch, repo + fail);
      const log = run(
        process.execPath,
        ["--experimental-strip-types", resolve("adapters/action.mjs")],
        fail === "true" ? 1 : 0,
        cwd,
        { PI_DOCUMENT: "AGENTS.md", PI_FAIL: fail, GITHUB_OUTPUT: output },
      );
      assert.equal(
        readFileSync(output, "utf8"),
        "checked=" + expected.items.length + "\nmissing=" + missing.length + "\n",
      );
      for (const row of missing)
        assert.ok(log.includes("line=" + row.line + "::Missing " + row.path + "."));
    }
    console.log(
      repo,
      expected.base,
      "CLI + gh + MCP + Action",
      expected.items.length,
      "checked",
      missing.length,
      "missing",
    );
  }
  const pair = artifact("marked-empty-code-block");
  const dir = join(scratch, "marked");
  mkdirSync(dir);
  const archive = execFileSync("git", ["-C", "dist/marked-lab", "archive", pair.base], {
    maxBuffer: 50 * 1024 * 1024,
  });
  execFileSync("tar", ["-xf", "-", "-C", dir], { input: archive });
  mkdirSync(join(dir, ".pi-memo"));
  writeFileSync(join(dir, ".pi-memo/rules.md"), renderRulesMarkdown([pair.rule]));
  await withClient(dir, async (call) => {
    const checks = await call("validate_rules");
    assert.equal(checks[0].status, "matched");
    assert.equal(checks[0].withheld, false);
    const result = await call("retrieve_rules", { task: pair.armA.prompt });
    assert.deepEqual(result.rules, [{ id: pair.rule.id, prescription: pair.rule.prescription }]);
    console.log("marked", pair.base, "MCP matched and returned", result.rules[0].id);
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
