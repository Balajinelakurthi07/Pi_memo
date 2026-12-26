import { inspectEvidence, readScripts } from "./script-check.js";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AgentLoopConfig } from "../core/types.js";
import type { EpisodeEntry, FailureTransition } from "./types.js";

export interface EpisodeStoreOptions {
	rootDir: string;
	workspace?: string;
	taskPrompt: string;
}

async function fileExists(targetPath: string): Promise<boolean> {
	try {
		await fs.access(targetPath);
		return true;
	} catch {
		return false;
	}
}

export function normalizeErrorSignature(rawError: string): string {
	const lines = rawError
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	const errorLine = lines.find((line) => /\b(Error|AssertionError):|\bTS\d+:/i.test(line)) ?? lines[0] ?? "";

	return errorLine
		.replace(/"[^"]*"/g, '"<PATH>"')
		.replace(/(?:\/[\w.-]+)+|(?:(?:\.\.?\/)+[\w.-/]+)/g, "<PATH>")
		.replace(/:\d+(?::\d+)?/g, ":<LINE>")
		.replace(/\b(Error|AssertionError)\b/gi, "<ERROR>")
		.replace(/\bTS\d+\b/g, "TS<N>")
		.replace(/\b\d+\b/g, "<N>")
		.slice(0, 120);
}

let episodeCounter = 0;

export function createEpisodeRecorder(options: EpisodeStoreOptions): {
	afterToolCall: NonNullable<AgentLoopConfig["afterToolCall"]>;
	finalize: (
		outcome: "success" | "failure",
		totalTurns: number,
		verification?: EpisodeEntry["verification"],
	) => Promise<EpisodeEntry>;
} {
	const transitions: FailureTransition[] = [];
	let pendingFailure: FailureTransition | null = null;

	const afterToolCall: NonNullable<AgentLoopConfig["afterToolCall"]> = async ({
		toolCall,
		args,
		result,
		isError,
	}) => {
		const text = result.content
			.filter((b) => b.type === "text")
			.map((b) => b.text)
			.join("\n");

		if (isError) {
			if (pendingFailure) {
				transitions.push({
					...pendingFailure,
					resolved: false,
				});
			}

			pendingFailure = {
				errorSignature: normalizeErrorSignature(text),
				rawSnippet: text.slice(0, 300),
				failedTool: toolCall.name,
				resolved: false,
			};
			return undefined;
		}

		if (pendingFailure && toolCall.name !== "read") {
			let evidence: FailureTransition["evidence"];
			if (toolCall.name === "bash" && typeof args.command === "string" && /npm\s+run/.test(args.command)) {
				const root = options.workspace ?? options.rootDir;
				const c = await inspectEvidence(root, { prescription: args.command }, await readScripts(root));
				if (!c.withheld && Object.keys(c.snapshot).length)
					evidence = { prescription: args.command, scriptSnapshot: c.snapshot, fileSnapshot: c.files };
			}
			const workspace = options.workspace ?? options.rootDir;
			const recoveryPath = ["edit", "write"].includes(toolCall.name) && typeof args.path === "string"
				? path.relative(workspace, path.resolve(workspace, args.path)).split(path.sep).join("/")
				: undefined;
			const recoveryAction = `${toolCall.name}(${JSON.stringify(args)})`;
			transitions.push({
				...pendingFailure,
				recoveryPath,
				recoveryAction,
				evidence,
				resolved: true,
			});
			pendingFailure = null;
		}

		return undefined;
	};

	async function detectRepoStack(): Promise<string[]> {
		const stack: string[] = [];

		if (await fileExists(path.join(options.workspace ?? options.rootDir, "package.json"))) {
			stack.push("node");
		}
		if (await fileExists(path.join(options.workspace ?? options.rootDir, "tsconfig.json"))) {
			stack.push("typescript");
		}
		if (
			(await fileExists(path.join(options.rootDir, "pyproject.toml"))) ||
			(await fileExists(path.join(options.rootDir, "requirements.txt")))
		) {
			stack.push("python");
		}
		if (await fileExists(path.join(options.rootDir, "Cargo.toml"))) {
			stack.push("rust");
		}

		return stack;
	}

	async function finalize(
		outcome: "success" | "failure",
		totalTurns: number,
		verification?: EpisodeEntry["verification"],
	): Promise<EpisodeEntry> {
		if (pendingFailure) {
			transitions.push({
				...pendingFailure,
				resolved: false,
			});
			pendingFailure = null;
		}

		const entry: EpisodeEntry = {
			id: `ep_${Date.now()}_${++episodeCounter}`,
			timestamp: Date.now(),
			verification,
			repoStack: await detectRepoStack(),
			taskSummary: options.taskPrompt.slice(0, 200),
			outcome,
			totalTurns,
			transitions,
		};

		const memoDir = path.join(options.rootDir, ".pi-memo");
		await fs.mkdir(memoDir, { recursive: true });
		await fs.appendFile(path.join(memoDir, "episodes.jsonl"), `${JSON.stringify(entry)}\n`, "utf-8");

		return entry;
	}

	return { afterToolCall, finalize };
}
