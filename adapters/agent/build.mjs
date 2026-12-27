import { build } from "esbuild";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
const result = await build({
  entryPoints: ["agent.mjs"],
  outfile: "cli.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  minify: true,
  legalComments: "inline",
  metafile: true,
  banner: { js: "#!/usr/bin/env node" },
});
chmodSync("cli.cjs", 0o755);

// Include the licenses of all dependencies present in the executable.
const notices = new Map();
for (const file of Object.keys(result.metafile.outputs["cli.cjs"].inputs)) {
  if (!file.includes("node_modules/")) continue;
  let dir = dirname(resolve(file));
  while (dir !== dirname(dir)) {
    const name = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT"].find((f) =>
      existsSync(join(dir, f)),
    );
    if (name && existsSync(join(dir, "package.json"))) {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json")));
      notices.set(pkg.name + "@" + pkg.version, readFileSync(join(dir, name), "utf8"));
      break;
    }
    dir = dirname(dir);
  }
  if (dir === dirname(dir)) throw Error("Missing license for " + file);
}
writeFileSync(
  "cli.cjs.LEGAL.txt",
  [...notices]
    .sort()
    .map(([name, text]) => name + "\n" + text)
    .join("\n"),
);
