// Fetch only public manifest metadata. No installation or package execution.
import { inspectRule } from "../dist/memory/script-check.js";
import { writeFile } from "node:fs/promises";
const projects = {
	express: ["4.18.2", "4.21.2", "5.1.0"],
	vite: ["4.5.0", "5.4.0", "6.0.0"],
	eslint: ["8.57.0", "9.0.0", "9.20.0"],
	typescript: ["4.9.5", "5.3.3", "5.8.3"],
	prettier: ["2.8.8", "3.0.0", "3.5.3"],
	axios: ["1.4.0", "1.7.0", "1.8.4"],
};
const rows = [];
for (const [name, versions] of Object.entries(projects)) {
	const releases = await Promise.all(
		versions.map(async (version) => {
			const source = "https://registry.npmjs.org/" + name + "/" + version;
			const response = await fetch(source);
			if (!response.ok) throw Error(source);
			const pkg = await response.json();
			return { source, scripts: pkg.scripts ?? {} };
		}),
	);
	for (let i = 1; i < releases.length; i++) {
		const prev = releases[i - 1],
			next = releases[i];
		for (const key of Object.keys(prev.scripts)) {
			if (!/^[\w:@./-]+$/.test(key)) continue;
			const rule = { prescription: "npm run " + key };
			const before = inspectRule(rule, prev.scripts);
			const check = inspectRule({ ...rule, scriptSnapshot: before.snapshot }, next.scripts);
			const kind = before.withheld
				? "incomplete baseline"
				: !Object.hasOwn(next.scripts, key)
					? "removed"
					: prev.scripts[key] !== next.scripts[key]
						? "body changed"
						: check.withheld
							? "dependency changed"
							: "unchanged";
			rows.push({ name, from: versions[i - 1], to: versions[i], key, kind, status: check.status });
		}
	}
}
const counts = {};
for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
console.log(counts);
console.table(
	Object.keys(projects).map((name) => ({
		name,
		...Object.fromEntries(
			Object.keys(counts).map((k) => [k, rows.filter((r) => r.name === name && r.kind === k).length]),
		),
	})),
);
await writeFile(
	"eval/artifacts/script-history.json",
	JSON.stringify({ projects, counts, rows }, null, 2) + "\n",
);
