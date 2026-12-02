import * as fs from "node:fs/promises";
import * as path from "node:path";
import { DistilledRuleSchema, toProviderJsonSchema } from "../core/schemas.js";
import { normalizeErrorSignature } from "./episode-store.js";
const GENERIC_EXIT_LINE_RE = /^(?:\[Timed out after [^\]]+\]\s*)?(?:exit\s*code\s*:?\s*(?:<n>|\d+)|command\s+failed(?:\s+with\s+exit\s+code\s+(?:<n>|\d+))?)\.?$/i;
export function isGenericExitString(text) {
    const trimmed = text.trim();
    if (!trimmed)
        return true;
    return GENERIC_EXIT_LINE_RE.test(trimmed);
}
export function extractNormalizedErrorClass(tr) {
    if (tr.errorSignature && !isGenericExitString(tr.errorSignature)) {
        return tr.errorSignature;
    }
    const meaningfulLines = tr.rawSnippet
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !isGenericExitString(l));
    if (meaningfulLines.length === 0) {
        return null;
    }
    const normalized = normalizeErrorSignature(meaningfulLines.join("\n"));
    if (!normalized || isGenericExitString(normalized)) {
        return null;
    }
    return normalized;
}
export function buildClusterKey(repoStack, tr) {
    const errorClass = extractNormalizedErrorClass(tr);
    if (!errorClass) {
        return null;
    }
    const stackKey = [...repoStack]
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join("+") || "generic";
    return {
        clusterKey: `${stackKey}::${errorClass}`,
        errorClass,
    };
}
function extractJsonObject(raw) {
    const stripped = raw
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start === -1 || end === -1) {
        throw new Error("No JSON object found in distiller output");
    }
    return JSON.parse(stripped.slice(start, end + 1));
}
export function renderRulesMarkdown(rules) {
    if (rules.length === 0) {
        return "# Pi-Memo Learned Rules\n\nNo distilled rules yet.\n";
    }
    const sections = rules.map((rule) => {
        const stackStr = rule.triggerStack.join(",") || "any";
        const sourcesStr = rule.sourceEpisodeIds.join(",") || "none";
        const triggersStr = rule.triggerKeywords.join(", ") || "general";
        const confStr = rule.confidence.toFixed(2);
        return [
            `## Rule ${rule.id} (confidence: ${confStr} | stack: ${stackStr} | sources: ${sourcesStr})`,
            `- **Triggers:** ${triggersStr}`,
            `- **Diagnosis:** ${rule.diagnosis}`,
            `- **Rule:** ${rule.prescription}`,
        ].join("\n");
    });
    return `# Pi-Memo Learned Rules\n\n${sections.join("\n\n")}\n`;
}
export async function distillRulesFromEpisodes(options) {
    const minOccurrences = options.minOccurrences ?? 2;
    const memoDir = path.join(options.rootDir, ".pi-memo");
    const episodesPath = path.join(memoDir, "episodes.jsonl");
    const rulesPath = path.join(memoDir, "rules.md");
    let rawJsonl;
    try {
        rawJsonl = await fs.readFile(episodesPath, "utf-8");
    }
    catch {
        return [];
    }
    const episodes = rawJsonl
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line));
    // 1. Group resolved transitions across distinct episodes by (stack, normalizedErrorClass)
    const clusters = new Map();
    for (const ep of episodes) {
        for (const tr of ep.transitions) {
            const resolvedTr = tr;
            if (!resolvedTr.resolved || !resolvedTr.recoveryAction)
                continue;
            const keyInfo = buildClusterKey(ep.repoStack, resolvedTr);
            if (!keyInfo)
                continue;
            let bucket = clusters.get(keyInfo.clusterKey);
            if (!bucket) {
                bucket = {
                    clusterKey: keyInfo.clusterKey,
                    errorSignature: keyInfo.errorClass,
                    episodeIds: new Set(),
                    stacks: new Set(),
                    samples: [],
                };
                clusters.set(keyInfo.clusterKey, bucket);
            }
            bucket.episodeIds.add(ep.id);
            for (const tag of ep.repoStack) {
                bucket.stacks.add(tag);
            }
            if (bucket.samples.length < 4) {
                bucket.samples.push({
                    episodeId: ep.id,
                    failedTool: resolvedTr.failedTool,
                    rawSnippet: resolvedTr.rawSnippet,
                    recoveryAction: resolvedTr.recoveryAction,
                });
            }
        }
    }
    // 2. Filter to recurring patterns across at least `minOccurrences` episodes
    const qualifying = Array.from(clusters.values()).filter((bucket) => bucket.episodeIds.size >= minOccurrences);
    const rules = [];
    let ruleIdx = 1;
    const systemPrompt = "You diagnose recurring software engineering agent failures and write concise preventive rules. " +
        "Always diagnose the root cause FIRST before writing the prescription. " +
        'Return ONLY JSON: {"diagnosis":string,"prescription":string,"triggerKeywords":string[],"confidence":number}';
    for (const bucket of qualifying) {
        const promptMessage = {
            role: "user",
            content: `Error signature: ${bucket.errorSignature}\n` +
                `Seen across ${bucket.episodeIds.size} episodes in stack [${Array.from(bucket.stacks).join(", ")}].\n` +
                `Failure -> Recovery samples:\n${JSON.stringify(bucket.samples, null, 2)}`,
            timestamp: Date.now(),
        };
        try {
            const stream = await options.streamFn(options.fastModel, { systemPrompt, messages: [promptMessage] }, {
                apiKey: options.apiKey,
                responseSchema: toProviderJsonSchema(DistilledRuleSchema),
                temperature: 0,
            });
            const reply = await stream.result();
            const text = reply.content
                .filter((b) => b.type === "text")
                .map((b) => b.text)
                .join("");
            const rawParsed = extractJsonObject(text);
            const validation = DistilledRuleSchema.safeParse(rawParsed);
            if (!validation.success) {
                const issues = validation.error.issues
                    .map((i) => `${i.path.join(".")}: ${i.message}`)
                    .join("; ");
                console.error(`[PatternDistiller] DistilledRuleSchema validation failed for cluster "${bucket.clusterKey}": ${issues}`);
                continue;
            }
            const id = `R-${String(ruleIdx).padStart(2, "0")}`;
            ruleIdx++;
            rules.push({
                id,
                triggerStack: Array.from(bucket.stacks),
                triggerKeywords: validation.data.triggerKeywords,
                diagnosis: validation.data.diagnosis,
                prescription: validation.data.prescription,
                confidence: validation.data.confidence,
                sourceEpisodeIds: Array.from(bucket.episodeIds),
            });
        }
        catch (err) {
            console.error(`[PatternDistiller] Failed to distill cluster "${bucket.clusterKey}":`, err instanceof Error ? err.message : err);
        }
    }
    // 3. Persist human-readable, auditable rules.md
    await fs.mkdir(memoDir, { recursive: true });
    await fs.writeFile(rulesPath, renderRulesMarkdown(rules), "utf-8");
    return rules;
}
//# sourceMappingURL=pattern-distiller.js.map