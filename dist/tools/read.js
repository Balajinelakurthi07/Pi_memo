import { LocalSandbox } from "../sandbox/local-sandbox.js";
function toSandbox(sandboxOrRootDir) {
    return typeof sandboxOrRootDir === "string" ? new LocalSandbox(sandboxOrRootDir) : sandboxOrRootDir;
}
export function createReadTool(sandboxOrRootDir) {
    const sandbox = toSandbox(sandboxOrRootDir);
    return {
        name: "read",
        description: "Read file contents with line numbers. Supports optional 1-based offset and limit.",
        parameters: {
            type: "object",
            properties: {
                path: { type: "string" },
                offset: { type: "number" },
                limit: { type: "number" },
            },
            required: ["path"],
        },
        executionMode: "parallel",
        async execute(_id, args) {
            try {
                const fileContent = await sandbox.readFile(String(args.path));
                const lines = fileContent.split("\n");
                const offset = args.offset ? Math.max(1, Number(args.offset)) : 1;
                const limit = args.limit ? Math.min(200, Number(args.limit)) : 200;
                const sliced = lines.slice(offset - 1, offset + limit - 1);
                const formatted = sliced.map((line, index) => `${offset + index} | ${line}`).join("\n");
                return { content: [{ type: "text", text: formatted }], isError: false };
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
//# sourceMappingURL=read.js.map