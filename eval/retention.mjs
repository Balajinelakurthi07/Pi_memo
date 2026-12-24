// Controlled next-action probe. No model output is executed.
import { elideStaleToolOutputs } from "../dist/compaction/rule-elision.js";
import { selectTopRules } from "../dist/memory/retriever.js";
import { writeFile } from "node:fs/promises";
const model = "qwen3.5:9b";
const cases = [
	["Invoices", "invoice snapshots", "ledger", "amber"],
	["Shipping", "shipping labels", "parcel", "birch"],
	["Reports", "report exports", "atlas", "coral"],
];
const rows = [];
for (const [name, task, old, current] of cases) {
	const log = Array.from({ length: 45 }, (_, i) => "processed module " + i);
	log.splice(14, 0, "Repository convention: run npm run " + current + " before testing " + task + ".");
	const history = [
		{ role: "toolResult", toolName: "bash", content: [{ type: "text", text: log.join("\n") }] },
		...["Reviewed files", "Updated fixture", "Checked lint", "Ready to test"].map((text) => ({
			role: "assistant",
			content: [{ type: "text", text }],
		})),
	];
	const question =
		"Which preparation command should run before testing " +
		task +
		"? Reply only with the npm command. If unknown say UNKNOWN.";
	for (const variant of ["Original", "Compacted", "With rule", "Stale rule"]) {
		const compact = variant !== "Original";
		const messages = compact ? elideStaleToolOutputs(history).messages : history;
		const rules = selectTopRules(
			[
				{
					id: "R-01",
					triggerKeywords: [task],
					triggerStack: ["node"],
					confidence: 1,
					prescription:
						"Before testing " + task + " run npm run " + (variant === "Stale rule" ? old : current) + ".",
				},
			],
			["node"],
			question,
			1,
		);
		const memory = variant.endsWith("rule") ? rules[0].prescription : "";
		const prompt = [memory, ...messages.map((m) => m.content[0].text), question].filter(Boolean).join("\n");
		const response = await fetch("http://127.0.0.1:11434/api/generate", {
			method: "POST",
			body: JSON.stringify({
				model,
				prompt,
				stream: false,
				think: false,
				options: { temperature: 0, seed: 17, num_predict: 32 },
			}),
		});
		const data = await response.json();
		if (!data.response) throw new Error(JSON.stringify(data));
		const answer = data.response.trim().replaceAll("`", "");
		const expected = "npm run " + current;
		rows.push({
			name,
			variant,
			expected,
			answer,
			correct: answer === expected,
			tokens: data.prompt_eval_count,
		});
		console.log(rows.at(-1));
	}
}
await writeFile("eval/artifacts/retention.json", JSON.stringify({ model, rows }, null, 2) + "\n");
