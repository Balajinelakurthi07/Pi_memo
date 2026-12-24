// Create a standalone, offline copy of the public replay UI from Vite's production bundle.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = new URL("dist/", import.meta.url);
const asset = (name) => readFileSync(new URL(name, dir));
let html = asset("index.html")
  .toString()
  .replace(/<link\b[^>]+https:\/\/fonts\.[^>]+>/g, "");
html = html.replace(
  /<script type="module" crossorigin src="\/(assets\/[\w.-]+\.js)"><\/script>/,
  (_, src) =>
    '<script type="module" src="data:text/javascript;base64,' +
    Buffer.from(
      asset(src)
        .toString()
        .replace("/pi-memo.mp4", "data:video/mp4;base64," + asset("pi-memo.mp4").toString("base64")),
    ).toString("base64") +
    '"></script>',
);
html = html.replace(
  /<link rel="stylesheet" crossorigin href="\/(assets\/[\w.-]+\.css)">/,
  (_, src) => "<style>" + asset(src).toString() + "</style>",
);
assert.ok(
  html.includes("<style>") && html.includes("data:text/javascript;base64,") && !html.includes('"/assets/'),
);
writeFileSync(new URL("Pi-Memo.html", dir), html);
