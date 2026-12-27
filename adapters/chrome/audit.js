import { checkPaths } from "./path-check.js";
const folder = document.querySelector("#folder");
const doc = document.querySelector("#doc");
const results = document.querySelector("#results");
let files,
  revision = 0;

folder.onchange = () => {
  files = new Map();
  for (const file of folder.files) {
    const parts = file.webkitRelativePath.split("/").slice(1);
    if (!parts.includes(".git") && !parts.includes("node_modules")) files.set(parts.join("/"), file);
  }
  const docs = [...files.keys()].filter((path) => /\.md$/i.test(path)).sort();
  doc.replaceChildren(...docs.map((path) => new Option(path, path)));
  doc.disabled = !docs.length;
  doc.value = ["AGENTS.md", "CLAUDE.md", "rules.md"].find((name) => files.has(name)) ?? docs[0] ?? "";
  audit();
};
doc.onchange = audit;

async function audit() {
  const current = ++revision;
  const file = files.get(doc.value);
  results.textContent = file ? "Checking…" : "No Markdown files in this folder.";
  if (!file) return;
  try {
    const text = await file.text();
    if (current !== revision) return;
    const items = checkPaths(text, files.keys());
    const missing = items.filter((item) => !item.exists);
    results.textContent = items.length
      ? missing.length + " missing of " + items.length + " references checked"
      : "No supported paths found.";
    for (const item of [...missing, ...items.filter((i) => i.exists)]) {
      const row = document.createElement("details");
      row.open = !item.exists;
      const title = document.createElement("summary");
      title.textContent = (item.exists ? "Found" : "Missing") + " · L" + item.line + " · " + item.path;
      row.append(title);
      if (!item.exists && !item.suggestions.length) row.append("No close match.");
      for (const path of item.suggestions) {
        const code = document.createElement("code");
        code.textContent = "Candidate → " + path;
        row.append(code);
      }
      results.append(row);
    }
  } catch {
    if (current === revision) results.textContent = "Could not read this file. Select the folder again.";
  }
}
