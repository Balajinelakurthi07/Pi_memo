import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
export async function saveSessionTranscript(rootDir, meta, messages, extraEvents = []) {
    const sessionsDir = path.join(rootDir, ".pi-memo", "sessions");
    await fs.mkdir(sessionsDir, { recursive: true });
    const timestamp = Date.now();
    const id = randomUUID().slice(0, 8);
    const filePath = path.join(sessionsDir, `${timestamp}-${id}.jsonl`);
    const fullMeta = { id, timestamp, ...meta };
    const lines = [
        JSON.stringify({ type: "session_meta", ...fullMeta }),
        ...extraEvents.map((ev) => JSON.stringify(ev)),
        ...messages.map((m) => JSON.stringify(m)),
    ];
    await fs.writeFile(filePath, `${lines.join("\n")}\n`, "utf-8");
    return filePath;
}
export async function readMemorySummary(rootDir) {
    const memoDir = path.join(rootDir, ".pi-memo");
    let rulesMarkdown = "(no .pi-memo/rules.md found)";
    try {
        rulesMarkdown = await fs.readFile(path.join(memoDir, "rules.md"), "utf-8");
    }
    catch {
        // keep default
    }
    let episodeCount = 0;
    try {
        const raw = await fs.readFile(path.join(memoDir, "episodes.jsonl"), "utf-8");
        episodeCount = raw
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l.length > 0).length;
    }
    catch {
        // keep 0
    }
    return { rulesMarkdown, episodeCount };
}
export async function readSessionHistory(rootDir, limit = 15) {
    const sessionsDir = path.join(rootDir, ".pi-memo", "sessions");
    let files;
    try {
        files = (await fs.readdir(sessionsDir))
            .filter((f) => f.endsWith(".jsonl"))
            .sort()
            .reverse()
            .slice(0, limit);
    }
    catch {
        return [];
    }
    const summaries = [];
    for (const file of files) {
        try {
            const raw = await fs.readFile(path.join(sessionsDir, file), "utf-8");
            const firstLine = raw.split("\n")[0]?.trim();
            if (!firstLine)
                continue;
            const parsed = JSON.parse(firstLine);
            summaries.push({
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
        }
        catch {
            // skip malformed session file
        }
    }
    return summaries;
}
//# sourceMappingURL=session-store.js.map