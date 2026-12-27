import { parse } from "yaml";
import { z } from "zod";
import type { DistilledRule } from "./types.js";
import { parseRulesMarkdown } from "./retriever.js";

const ruleSchema = z.object({
	id: z.string().regex(/^[\w-]+$/),
	prescription: z.string().trim().min(1),
	diagnosis: z.string().default(""),
	triggerKeywords: z.array(z.string()).default([]),
	triggerStack: z.array(z.string()).default([]),
	sourceEpisodeIds: z.array(z.string()).default([]),
	confidence: z.number().min(0).max(1).default(0.5),
	paths: z.array(z.string()).optional(),
	scriptSnapshot: z.record(z.string(), z.string()).optional(),
	fileSnapshot: z.record(z.string(), z.object({ code: z.string(), raw: z.string() })).optional(),
	requiredPaths: z.array(z.string().regex(/^[\w.-]+(?:\/[\w.-]+)*$/)
		.refine(value => !value.split("/").some(segment => segment === "." || segment === ".."))).default([]),
}).strict();

export function readRuleFile(text: string, filename: string): (DistilledRule & { requiredPaths: string[] })[] {
	const rules = /\.ya?ml$/i.test(filename)
		? z.object({ rules: z.array(ruleSchema).min(1) }).strict().parse(parse(text, { maxAliasCount: 0 })).rules
		: parseRulesMarkdown(text).map(rule => ({ ...rule, requiredPaths: [] }));
	if (!rules.length || new Set(rules.map(rule => rule.id)).size !== rules.length) {
		throw Error("Expected at least one rule with a unique ID");
	}
	return rules;
}
