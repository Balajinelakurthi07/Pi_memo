import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AgentMessage } from "../core/types.js";

export interface SessionMeta {
	parentId?: string;
	verification?: "verified" | "failed" | "unverified";
	id: string;
	timestamp: number;
	prompt: string;
	provider: string;
	model: string;
	mode: string;
	sandbox?: string;
	outcome: "success" | "failure" | "max_turns_reached";
	turns: number;
	inputTokens?: number;
	outputTokens?: number;
	totalTokens: number;
	loopBlocks?: number;
	verificationRetries?: number;
	rulesInjected?: number;
	compactionEvents?: number;
	toolCalls?: number;
	durationMs?: number;
}

export interface SessionExtraEvent {
	type: "rule_check" | "compaction_event" | "rule_injection" | "tool_call";
	timestamp: number;
	[key: string]: unknown;
}

export async function saveSessionTranscript(
	rootDir: string,
	meta: Omit<SessionMeta, "id" | "timestamp">,
	messages: AgentMessage[],
	extraEvents: SessionExtraEvent[] = [],
): Promise<string> {
	const sessionsDir = path.join(rootDir, ".pi-memo", "sessions");
	await fs.mkdir(sessionsDir, { recursive: true });

	const timestamp = Date.now();
	const id = randomUUID().slice(0, 8);
	const filePath = path.join(sessionsDir, `${timestamp}-${id}.jsonl`);

	const fullMeta: SessionMeta = { id, timestamp, ...meta };
	const lines = [
		JSON.stringify({ type: "session_meta", ...fullMeta }),
		...extraEvents.map((ev) => JSON.stringify(ev)),
		...messages.map((m) => JSON.stringify(m)),
	];
	await fs.writeFile(filePath, `${lines.join("\n")}\n`, "utf-8");
	return filePath;
}

export async function readMemorySummary(rootDir: string): Promise<{
	rulesMarkdown: string;
	episodeCount: number;
}> {
	const memoDir = path.join(rootDir, ".pi-memo");
	let rulesMarkdown = "(no .pi-memo/rules.md found)";
	try {
		rulesMarkdown = await fs.readFile(path.join(memoDir, "rules.md"), "utf-8");
	} catch {
		// keep default
	}

	let episodeCount = 0;
	try {
		const raw = await fs.readFile(path.join(memoDir, "episodes.jsonl"), "utf-8");
		episodeCount = raw
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => l.length > 0).length;
	} catch {
		// keep 0
	}

	return { rulesMarkdown, episodeCount };
}

export async function readSessionHistory(rootDir: string, limit = 15): Promise<SessionMeta[]> {
	const sessionsDir = path.join(rootDir, ".pi-memo", "sessions");
	let files: string[];
	try {
		files = (await fs.readdir(sessionsDir))
			.filter((f) => f.endsWith(".jsonl"))
			.sort()
			.reverse()
			.slice(0, limit);
	} catch {
		return [];
	}

	const summaries: SessionMeta[] = [];
	for (const file of files) {
		try {
			const raw = await fs.readFile(path.join(sessionsDir, file), "utf-8");
			const firstLine = raw.split("\n")[0]?.trim();
			if (!firstLine) continue;
			const parsed = JSON.parse(firstLine) as Partial<SessionMeta>;
			summaries.push({
				parentId: parsed.parentId,
				verification: parsed.verification,
				id: parsed.id ?? file.replace(/\.jsonl$/, ""),
				timestamp: parsed.timestamp ?? 0,
				prompt: parsed.prompt ?? "",
				provider: parsed.provider ?? "unknown",
				model: parsed.model ?? "unknown",
				mode: parsed.mode ?? "unknown",
				sandbox: parsed.sandbox,
				outcome: parsed.outcome ?? "failure",
				turns: parsed.turns ?? 0,
				inputTokens: parsed.inputTokens,
				outputTokens: parsed.outputTokens,
				totalTokens: parsed.totalTokens ?? 0,
				loopBlocks: parsed.loopBlocks,
				verificationRetries: parsed.verificationRetries,
				rulesInjected: parsed.rulesInjected,
				compactionEvents: parsed.compactionEvents,
				toolCalls: parsed.toolCalls,
				durationMs: parsed.durationMs,
			});
		} catch {
			// skip malformed session file
		}
	}

	return summaries;
}

/** Read a saved run without re-executing any recorded commands. */
export async function formatSession(rootDir: string, id: string): Promise<string> {
	if (!/^[a-f0-9]{8}$/.test(id)) throw new Error("Expected an eight-character session ID from history.");
	const dir = path.join(rootDir, ".pi-memo", "sessions");
	const matches = (await fs.readdir(dir)).filter((name) => name.endsWith(`-${id}.jsonl`));
	if (matches.length !== 1) throw new Error(`Found ${matches.length} sessions for ${id} in ${dir}`);
	const file = path.join(dir, matches[0]);
	const rows = (await fs.readFile(file, "utf8"))
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	const meta = rows.shift();
	if (meta?.type !== "session_meta" || meta.id !== id) throw new Error("Invalid session metadata");
	const lines = [
		file,
		`${meta.outcome} · ${meta.verification ?? "verification unknown"} · ${meta.model} · ${meta.turns} turns · ${meta.totalTokens} tokens`,
	];
	for (const row of rows) {
		if (!row.role) {
			if (row.type !== "tool_call") lines.push(JSON.stringify(row));
			continue;
		}
		lines.push(`\n[${row.role}${row.toolName ? " · " + row.toolName : ""}]`);
		if (typeof row.content === "string") lines.push(row.content);
		else
			for (const block of row.content ?? []) {
				if (block.type === "text") lines.push(block.text);
				if (block.type === "toolCall") lines.push(block.name + " " + JSON.stringify(block.arguments));
			}
		if (row.errorMessage) lines.push(row.errorMessage);
	}
	return lines.join("\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

export async function readSession(root: string, id: string) {
	if (!/^[a-f0-9]{8}$/.test(id)) throw new Error("Invalid session ID");
	const dir = path.join(root, ".pi-memo", "sessions");
	const names = (await fs.readdir(dir)).filter((f) => f.endsWith("-" + id + ".jsonl"));
	if (names.length !== 1) throw new Error("Session not found or ambiguous");
	const raw = await fs.readFile(path.join(dir, names[0]), "utf8");
	const [meta, ...rows] = raw
		.trim()
		.split("\n")
		.map((l) => JSON.parse(l));
	if (meta.type !== "session_meta" || meta.id !== id) throw new Error("Invalid transcript");
	return {
		raw,
		meta: meta as SessionMeta,
		messages: rows.filter((m) => ["user", "assistant", "toolResult"].includes(m.role)) as AgentMessage[],
	};
}

export async function loadConversation(root: string, id?: string) {
	const messages: AgentMessage[] = [];
	const seen = new Set<string>();
	while (id) {
		if (seen.has(id)) throw new Error("Circular session history");
		seen.add(id);
		const run = await readSession(root, id);
		messages.unshift(
			...run.messages.filter((m) => m.role !== "assistant" || !["error", "aborted"].includes(m.stopReason)),
		);
		id = run.meta.parentId;
	}
	return messages;
}
