import { utility, epoch } from "./utility.js";
import { inspectEvidence, readScripts } from "./script-check.js";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AgentLoopConfig, ToolResultMessage } from "../core/types.js";
import type { DistilledRule } from "./types.js";

export interface RetrieverOptions {
	rootDir: string;
	workspace?: string;
	repoStack: string[];
	taskPrompt: string;
	onCheck?: (event: { id: string; status: string; reasons: string[]; withheld: boolean }) => void;
	onExposure?: (dir: string, id: string) => void;
	topK?: number; // Maximum three across all triggers
	activePaths?: () => string[];
	onSelection?: (eligible: DistilledRule[], selected: DistilledRule[]) => void;
}

const RULES_HEADER = "## Learned Workspace Rules (Pi-Memo)";

export function parseRulesMarkdown(markdown: string): DistilledRule[] {
	const rules: DistilledRule[] = [];
	const headerRegex =
		/^## Rule ([A-Za-z0-9_-]+)\s*\(confidence:\s*([0-9.]+)\s*\|\s*stack:\s*([^|]+)\|\s*sources:\s*([^)]+)\)\s*$/gm;

	const matches = Array.from(markdown.matchAll(headerRegex));
	for (let i = 0; i < matches.length; i++) {
		const current = matches[i];
		const startIdx = (current.index ?? 0) + current[0].length;
		const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? markdown.length) : markdown.length;
		const body = markdown.slice(startIdx, endIdx);

		const triggersMatch = body.match(/-\s*\*\*Triggers:\*\*\s*(.+)/i);
		const diagnosisMatch = body.match(/-\s*\*\*Diagnosis:\*\*\s*(.+)/i);
		const ruleMatch = body.match(/-\s*\*\*Rule:\*\*\s*(.+)/i);

		if (!ruleMatch) continue;

		const stackRaw = current[3].trim();
		const sourcesRaw = current[4].trim();

		const encoded = body.match(/^- \*\*Script fingerprints:\*\* (.+)$/m);
		let scriptSnapshot;
		if (encoded) {
			scriptSnapshot = JSON.parse(encoded[1]);
			if (!scriptSnapshot || typeof scriptSnapshot !== "object" || Array.isArray(scriptSnapshot))
				throw Error("Invalid script fingerprints");
		}
		const fileData = body.match(/^- \*\*File fingerprints:\*\* (.+)$/m);
		const fileSnapshot = fileData ? JSON.parse(fileData[1]) : undefined;
		if (fileData && (!fileSnapshot || typeof fileSnapshot !== "object" || Array.isArray(fileSnapshot)))
			throw Error("Invalid file fingerprints");
		const scope = body.match(/^- \*\*Paths:\*\*([^\r\n]*)/im);
		const paths = scope?.[1].split(",").map((value) => value.trim()).filter(Boolean);
		if (scope && !paths?.length) continue;
		rules.push({
			...(paths ? { paths } : {}),
			fileSnapshot,
			scriptSnapshot,
			id: current[1].trim(),
			confidence: Number.parseFloat(current[2]) || 0.5,
			triggerStack:
				stackRaw === "any"
					? []
					: stackRaw
							.split(",")
							.map((s) => s.trim())
							.filter(Boolean),
			sourceEpisodeIds:
				sourcesRaw === "none"
					? []
					: sourcesRaw
							.split(",")
							.map((s) => s.trim())
							.filter(Boolean),
			triggerKeywords: triggersMatch
				? triggersMatch[1]
						.split(",")
						.map((k) => k.trim().toLowerCase())
						.filter(Boolean)
				: [],
			diagnosis: diagnosisMatch ? diagnosisMatch[1].trim() : "",
			prescription: ruleMatch[1].trim(),
		});
	}

	return rules;
}

export function matchesScope(rule: DistilledRule, file: string): boolean {
	return rule.paths?.some((pattern) => path.posix.matchesGlob(file, pattern)) ?? false;
}

export function selectTopRules(
	rules: DistilledRule[],
	repoStack: string[],
	taskPrompt: string,
	topK = 3,
): DistilledRule[] {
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

			const rawScore = stackHits * 2 + keywordHits * 1.5;
			const weightedScore = rawScore * rule.confidence;

			return { rule, weightedScore, hasSignal: keywordHits > 0 };
		})
		.filter((item) => item.hasSignal && item.weightedScore > 0)
		.sort((a, b) => b.weightedScore - a.weightedScore);

	return scored.slice(0, topK).map((item) => item.rule);
}

export function selectReactiveRules(
	rules: DistilledRule[],
	stderrText: string,
	alreadyInjectedIds: ReadonlySet<string>,
	topK = 3,
): DistilledRule[] {
	const haystack = stderrText.toLowerCase();
	if (!haystack.trim()) return [];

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

export function formatRulesBlock(rules: DistilledRule[]): string {
	const lines = rules.map((r) =>
		r.diagnosis
			? `- [${r.id}] ${r.prescription} (Root cause: ${r.diagnosis})`
			: `- [${r.id}] ${r.prescription}`,
	);
	return `\n\n${RULES_HEADER}\n${lines.join("\n")}`;
}

function extractToolErrorText(msg: ToolResultMessage): string {
	const stderrDetail = typeof msg.details?.stderr === "string" ? msg.details.stderr : "";
	const contentText = msg.content.map((b) => b.text).join("\n");
	return [stderrDetail, contentText].filter(Boolean).join("\n");
}

export function createRuleRetriever(
	options: RetrieverOptions,
): NonNullable<AgentLoopConfig["prepareRequest"]> {
	const topK = Math.min(3, options.topK ?? 3);
	return async (req) => {
		const injectedRules: DistilledRule[] = [];
		const injectedRuleIds = new Set<string>();
		const scripts = await readScripts(options.workspace ?? options.rootDir);
		const dirs = new Map<string, string>();
		const allRules: DistilledRule[] = [];
		try {
			const md = await fs.readFile(path.join(options.rootDir, ".pi-memo", "rules.md"), "utf8");
			for (const rule of parseRulesMarkdown(md)) {
				const dir = await epoch(options.rootDir, rule);
				const u = await utility(options.rootDir, rule);
				const c = await inspectEvidence(options.workspace ?? options.rootDir, rule, scripts);
				options.onCheck?.({
					id: rule.id,
					status: u.status === "retired" ? "retired" : c.status,
					reasons: [...c.changed, ...c.missing, ...c.cosmetic, ...c.workspace],
					withheld: c.withheld || u.status === "retired",
				});
				if (!c.withheld && u.status !== "retired") {
					dirs.set(rule.id, dir);
					allRules.push({ ...rule, confidence: rule.confidence * u.weight });
				}
			}
		} catch {
			/* No usable rules for this turn. */
		}

		function addRules(candidates: DistilledRule[]): void {
			for (const rule of candidates) {
				if (injectedRules.length >= topK) return;
				if (!injectedRuleIds.has(rule.id)) {
					injectedRuleIds.add(rule.id);
					injectedRules.push(rule);
				}
			}
		}

		// Explicit scope is a boundary: text matches cannot reactivate a rule elsewhere.
		const unscoped = allRules.filter((rule) => !rule.paths);
		for (const file of options.activePaths?.() ?? []) {
			addRules(allRules.filter((rule) => matchesScope(rule, file))
				.sort((a, b) => b.confidence - a.confidence));
		}
		for (const msg of [...req.context.messages].reverse()) {
			if (injectedRules.length >= topK) break;
			if (msg.role === "toolResult" && msg.isError)
				addRules(selectReactiveRules(unscoped, extractToolErrorText(msg), injectedRuleIds, topK));
		}
		addRules(selectTopRules(unscoped, options.repoStack, options.taskPrompt, topK));
		const verifiedScriptRules = unscoped
			.filter(
				(rule) =>
					rule.scriptSnapshot &&
					Object.keys(rule.scriptSnapshot).some((scriptName) => Object.prototype.hasOwnProperty.call(scripts, scriptName)),
			)
			.sort((a, b) => b.confidence - a.confidence);
		addRules(verifiedScriptRules);
		options.onSelection?.(allRules, injectedRules);

		if (injectedRules.length === 0) {
			const idx = req.context.systemPrompt.indexOf("\n\n" + RULES_HEADER);
			if (idx !== -1)
				return { context: { ...req.context, systemPrompt: req.context.systemPrompt.slice(0, idx) } };
			return undefined;
		}

		for (const r of injectedRules) options.onExposure?.(dirs.get(r.id)!, r.id);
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
