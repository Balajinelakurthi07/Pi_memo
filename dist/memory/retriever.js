import * as fs from "node:fs/promises";
import * as path from "node:path";
const RULES_HEADER = "## Learned Workspace Rules (Pi-Memo)";
export function parseRulesMarkdown(markdown) {
    const rules = [];
    const headerRegex = /^## Rule ([A-Za-z0-9_-]+)\s*\(confidence:\s*([0-9.]+)\s*\|\s*stack:\s*([^|]+)\|\s*sources:\s*([^)]+)\)\s*$/gm;
    const matches = Array.from(markdown.matchAll(headerRegex));
    for (let i = 0; i < matches.length; i++) {
        const current = matches[i];
        const startIdx = (current.index ?? 0) + current[0].length;
        const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? markdown.length) : markdown.length;
        const body = markdown.slice(startIdx, endIdx);
        const triggersMatch = body.match(/-\s*\*\*Triggers:\*\*\s*(.+)/i);
        const diagnosisMatch = body.match(/-\s*\*\*Diagnosis:\*\*\s*(.+)/i);
        const ruleMatch = body.match(/-\s*\*\*Rule:\*\*\s*(.+)/i);
        if (!ruleMatch)
            continue;
        const stackRaw = current[3].trim();
        const sourcesRaw = current[4].trim();
        rules.push({
            id: current[1].trim(),
            confidence: Number.parseFloat(current[2]) || 0.5,
            triggerStack: stackRaw === "any" ? [] : stackRaw.split(",").map((s) => s.trim()).filter(Boolean),
            sourceEpisodeIds: sourcesRaw === "none" ? [] : sourcesRaw.split(",").map((s) => s.trim()).filter(Boolean),
            triggerKeywords: triggersMatch
                ? triggersMatch[1].split(",").map((k) => k.trim().toLowerCase()).filter(Boolean)
                : [],
            diagnosis: diagnosisMatch ? diagnosisMatch[1].trim() : "",
            prescription: ruleMatch[1].trim(),
        });
    }
    return rules;
}
export function selectTopRules(rules, repoStack, taskPrompt, topK = 3) {
    const normalizedStack = new Set(repoStack.map((s) => s.toLowerCase()));
    const haystack = taskPrompt.toLowerCase();
    const scored = rules
        .map((rule) => {
        let stackHits = 0;
        for (const tag of rule.triggerStack) {
            if (normalizedStack.has(tag.toLowerCase())) {
                stackHits++;
            }
        }
        let keywordHits = 0;
        for (const kw of rule.triggerKeywords) {
            if (kw && haystack.includes(kw.toLowerCase())) {
                keywordHits++;
            }
        }
        const rawScore = stackHits * 2 + keywordHits * 1.5 + (stackHits === 0 && keywordHits === 0 ? 0.25 : 0);
        const weightedScore = rawScore * rule.confidence;
        return { rule, weightedScore, hasSignal: stackHits > 0 || keywordHits > 0 };
    })
        .filter((item) => item.hasSignal && item.weightedScore > 0)
        .sort((a, b) => b.weightedScore - a.weightedScore);
    return scored.slice(0, topK).map((item) => item.rule);
}
export function selectReactiveRules(rules, stderrText, alreadyInjectedIds, topK = 3) {
    const haystack = stderrText.toLowerCase();
    if (!haystack.trim())
        return [];
    const scored = rules
        .filter((rule) => !alreadyInjectedIds.has(rule.id))
        .map((rule) => {
        let keywordHits = 0;
        for (const kw of rule.triggerKeywords) {
            if (kw && haystack.includes(kw.toLowerCase())) {
                keywordHits++;
            }
        }
        const weightedScore = keywordHits * 1.5 * rule.confidence;
        return { rule, keywordHits, weightedScore };
    })
        .filter((item) => item.keywordHits > 0 && item.weightedScore > 0)
        .sort((a, b) => b.weightedScore - a.weightedScore);
    return scored.slice(0, topK).map((item) => item.rule);
}
function formatRulesBlock(rules) {
    const lines = rules.map((r) => r.diagnosis
        ? `- [${r.id}] ${r.prescription} (Root cause: ${r.diagnosis})`
        : `- [${r.id}] ${r.prescription}`);
    return `\n\n${RULES_HEADER}\n${lines.join("\n")}`;
}
function extractToolErrorText(msg) {
    const stderrDetail = typeof msg.details?.stderr === "string" ? msg.details.stderr : "";
    const contentText = msg.content.map((b) => b.text).join("\n");
    return [stderrDetail, contentText].filter(Boolean).join("\n");
}
export function createRuleRetriever(options) {
    const topK = options.topK ?? 3;
    let loadedRules;
    let proactiveRan = false;
    const injectedRules = [];
    const injectedRuleIds = new Set();
    const scannedToolCallIds = new Set();
    async function ensureRulesLoaded() {
        if (loadedRules !== undefined)
            return loadedRules;
        const rulesPath = path.join(options.rootDir, ".pi-memo", "rules.md");
        try {
            const markdown = await fs.readFile(rulesPath, "utf-8");
            loadedRules = parseRulesMarkdown(markdown);
        }
        catch {
            loadedRules = [];
        }
        return loadedRules;
    }
    function addRules(candidates) {
        for (const rule of candidates) {
            if (!injectedRuleIds.has(rule.id)) {
                injectedRuleIds.add(rule.id);
                injectedRules.push(rule);
            }
        }
    }
    return async (req) => {
        const allRules = await ensureRulesLoaded();
        if (allRules.length === 0) {
            return undefined;
        }
        // 1. Proactive retrieval on Turn 1 (match repoStack + taskPrompt)
        if (!proactiveRan) {
            proactiveRan = true;
            addRules(selectTopRules(allRules, options.repoStack, options.taskPrompt, topK));
        }
        // 2. Reactive retrieval after any tool result with isError: true
        for (const msg of req.context.messages) {
            if (msg.role === "toolResult" && msg.isError && !scannedToolCallIds.has(msg.toolCallId)) {
                scannedToolCallIds.add(msg.toolCallId);
                const stderrText = extractToolErrorText(msg);
                addRules(selectReactiveRules(allRules, stderrText, injectedRuleIds, topK));
            }
        }
        if (injectedRules.length === 0) {
            return undefined;
        }
        const block = formatRulesBlock(injectedRules);
        const markerIdx = req.context.systemPrompt.indexOf(`\n\n${RULES_HEADER}`);
        if (markerIdx !== -1) {
            const currentBlock = req.context.systemPrompt.slice(markerIdx);
            if (currentBlock === block) {
                return undefined;
            }
            const basePrompt = req.context.systemPrompt.slice(0, markerIdx);
            return {
                context: {
                    ...req.context,
                    systemPrompt: `${basePrompt}${block}`,
                },
            };
        }
        return {
            context: {
                ...req.context,
                systemPrompt: `${req.context.systemPrompt}${block}`,
            },
        };
    };
}
//# sourceMappingURL=retriever.js.map