import { LocalSandbox } from "../sandbox/local-sandbox.js";
function toSandbox(sandboxOrRootDir) {
    return typeof sandboxOrRootDir === "string" ? new LocalSandbox(sandboxOrRootDir) : sandboxOrRootDir;
}
export function createWriteTool(sandboxOrRootDir) {
    const sandbox = toSandbox(sandboxOrRootDir);
    return {
        name: "write",
        description: "Create or overwrite a file with the given content.",
        parameters: {
            type: "object",
            properties: {
                path: { type: "string" },
                content: { type: "string" },
            },
            required: ["path", "content"],
        },
        executionMode: "sequential",
        async execute(_id, args) {
            try {
                await sandbox.writeFile(String(args.path), String(args.content));
                return { content: [{ type: "text", text: `Successfully wrote ${args.path}` }], isError: false };
            }
            catch (err) {
                return {
                    content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
                    isError: true,
                };
            }
        },
    };
}
//# sourceMappingURL=write.js.map