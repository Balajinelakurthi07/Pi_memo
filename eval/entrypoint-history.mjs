// Compare real source snapshots read-only. Fetch a bounded list of public JS entry points, never execute them.
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { inspectEvidence, pinEvidence, inspectRule } from "../dist/memory/script-check.js";
import history from "./artifacts/script-history.json" with { type: "json" };
const repos = { typescript: "microsoft/TypeScript", axios: "axios/axios", eslint: "eslint/eslint" };
const temp = await mkdtemp(join(tmpdir(), "pi-source-"));
async function get(url) {
	for (let i = 0; i < 3; i++) {
		try {
			const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
			if (res.status === 404) return null;
			if (res.ok) return await res.text();
		} catch {}
	}
	throw Error("Could not load " + url);
}
const rows = [];
try {
	for (const [name, repo] of Object.entries(repos)) {
		let prev;
		for (const version of history.projects[name]) {
			const base = "https://raw.githubusercontent.com/" + repo + "/v" + version + "/";
			const scripts = JSON.parse(await get(base + "package.json")).scripts;
			const root = join(temp, name, version);
			await mkdir(root, { recursive: true });
			const keys = Object.keys(scripts);
			const paths = new Set();
			for (const key of keys) {
				const probe = await inspectEvidence(root, { prescription: "npm run " + key }, scripts);
				for (const p of probe.missing)
					if (/^[\w./-]+\.[cm]?js$/.test(p) && !p.includes("..") && !p.startsWith("/")) paths.add(p);
			}
			for (const file of paths) {
				const source = await get(base + file);
				if (source !== null) {
					await mkdir(dirname(join(root, file)), { recursive: true });
					await writeFile(join(root, file), source);
				}
			}
			if (prev) {
				for (const key of Object.keys(prev.scripts)) {
					const rule = { prescription: "npm run " + key };
					const before = await inspectEvidence(prev.root, rule, prev.scripts);
					if (!Object.keys(before.files).length || before.withheld) continue;
					await pinEvidence(prev.root, rule, prev.scripts);
					if (inspectRule(rule, scripts).withheld) continue;
					const after = await inspectEvidence(root, rule, scripts);
					rows.push({
						name,
						repo,
						from: prev.version,
						to: version,
						key,
						oldFiles: before.files,
						newFiles: after.files,
						status: after.status,
						changed: after.changed,
						cosmetic: after.cosmetic,
						missing: after.missing,
					});
				}
			}
			prev = { scripts, root, version };
			console.log(name, version, paths.size);
		}
	}
	await writeFile("eval/artifacts/entrypoint-history.json", JSON.stringify(rows, null, 2) + "\n");
	console.log(
		rows.length,
		rows.filter((r) => r.status !== "matched").map((r) => [r.name, r.key, r.status, r.changed]),
	);
} finally {
	await rm(temp, { recursive: true, force: true });
}
