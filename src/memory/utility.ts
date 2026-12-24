import { mkdir, readFile, writeFile, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { digest } from "./script-check.js";
import type { DistilledRule } from "./types.js";
import { z } from "zod";

const exposure = z.object({
	pair: z.object({ withRule: z.boolean(), withoutRule: z.boolean() }).optional(),
	id: z.string().regex(/^[a-f0-9]{8}$/),
	time: z.number(),
	verification: z.enum(["verified", "failed", "unverified"]),
});
const vote = z.enum(["helpful", "harmful", "uncertain"]);
type Exposure = z.infer<typeof exposure>;
const key = (root: string, rule: DistilledRule) =>
	join(root, ".pi-memo", "utility", digest(JSON.stringify(rule)));
async function optional(path: string) {
	try {
		return await readFile(path, "utf8");
	} catch (e: any) {
		if (e.code !== "ENOENT") throw e;
	}
}
export async function epoch(root: string, rule: DistilledRule) {
	const version = (await optional(join(key(root, rule), "current"))) ?? "initial";
	if (!/^(initial|[a-f0-9-]{36})$/.test(version)) throw Error("Invalid review cycle");
	return join(key(root, rule), version);
}
async function publish(dir: string, file: string, value: string) {
	await mkdir(dir, { recursive: true });
	const tmp = join(dir, randomUUID() + ".tmp");
	await writeFile(tmp, value, { mode: 0o600 });
	await rename(tmp, join(dir, file));
}
export async function observe(dir: string, data: Exposure) {
	const row = exposure.parse(data);
	await publish(dir, row.id + ".json", JSON.stringify(row));
}
export async function utility(root: string, rule: DistilledRule) {
	const dir = await epoch(root, rule);
	let files: string[] = [];
	try {
		files = await readdir(dir);
	} catch (e: any) {
		if (e.code !== "ENOENT") throw e;
	}
	const rows = [];
	for (const name of files.filter((x) => /^[a-f0-9]{8}\.json$/.test(x))) {
		const row = exposure.parse(JSON.parse(await readFile(join(dir, name), "utf8")));
		const raw = await optional(join(dir, row.id + ".vote"));
		const pair = row.pair;
		const measured = !pair
			? null
			: pair.withRule === pair.withoutRule
				? "uncertain"
				: pair.withRule
					? "helpful"
					: "harmful";
		rows.push({
			...row,
			source: raw !== undefined ? "review" : pair ? "paired" : "open",
			vote: raw === undefined ? measured : vote.parse(raw),
		});
	}
	rows.sort((a, b) => b.time - a.time);
	const helpful = rows.filter((r) => r.vote === "helpful").length;
	const harmful = rows.filter((r) => r.vote === "harmful").length;
	const net = helpful - harmful;
	const status = net <= -2 ? "retired" : net < 0 ? "review" : "active";
	// Laplace smoothing relative to a neutral prior. Ties and unknowns carry no weight.
	const weight = (2 * (helpful + 1)) / (helpful + harmful + 2);
	return {
		status,
		helpful,
		harmful,
		unknown: rows.length - helpful - harmful,
		seen: rows.length,
		weight,
		rows,
		revision: digest(dir),
	};
}
export async function feedback(
	root: string,
	rule: DistilledRule,
	revision: string,
	id: string,
	value: string,
) {
	const dir = await epoch(root, rule);
	if (revision !== digest(dir)) throw Error("Rule changed. Refresh before reviewing.");
	const row = exposure.shape.id.parse(id);
	const observed = exposure.parse(JSON.parse(await readFile(join(dir, row + ".json"), "utf8")));
	if (observed.id !== row) throw Error("Session mismatch");
	await publish(dir, row + ".vote", vote.parse(value));
}
export async function restore(root: string, rule: DistilledRule, revision: string) {
	const current = await utility(root, rule);
	if (revision !== current.revision || current.status !== "retired") throw Error("Refresh before restoring.");
	await publish(key(root, rule), "current", randomUUID());
}
