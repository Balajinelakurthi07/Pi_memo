import type { AgentTool } from "../core/types.js";
import { LocalSandbox } from "../sandbox/local-sandbox.js";
import type { Sandbox } from "../sandbox/types.js";

function toSandbox(sandboxOrRootDir: Sandbox | string): Sandbox {
	return typeof sandboxOrRootDir === "string" ? new LocalSandbox(sandboxOrRootDir) : sandboxOrRootDir;
}

export function createEditTool(sandboxOrRootDir: Sandbox | string): AgentTool {
	const sandbox = toSandbox(sandboxOrRootDir);

	return {
		name: "edit",
		description: "Replace an exact unique substring in a file.",
		parameters: {
			type: "object",
			properties: {
				path: { type: "string" },
				oldText: { type: "string" },
				newText: { type: "string" },
			},
			required: ["path", "oldText", "newText"],
		},
		executionMode: "sequential",
		async execute(_id, args) {
			const relPath = String(args.path);
			const oldText = String(args.oldText);
			const newText = String(args.newText);
			if (!oldText) {
				return { content: [{ type: "text", text: "oldText cannot be empty" }], isError: true };
			}
			if (oldText === newText) {
				return {
					content: [{ type: "text", text: "No-op edit rejected: oldText and newText are identical." }],
					isError: true,
				};
			}

			try {
				const fileContent = await sandbox.readFile(relPath);
				const count = fileContent.split(oldText).length - 1;

				if (count === 0) {
					return { content: [{ type: "text", text: "oldText not found in file" }], isError: true };
				}
				if (count > 1) {
					return {
						content: [{ type: "text", text: `oldText matched ${count} times; provide more surrounding context` }],
						isError: true,
					};
				}

				const updated = fileContent.replace(oldText, () => newText);
				await sandbox.writeFile(relPath, updated);
				return { content: [{ type: "text", text: `Successfully edited ${relPath}` }], isError: false };
			} catch (err) {
				return {
					content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
					isError: true,
				};
			}
		},
	};
}
