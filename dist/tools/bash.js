import { LocalSandbox } from "../sandbox/local-sandbox.js";
const MAX_BASH_OUTPUT_CHARS = 16_000;
function toSandbox(sandboxOrRootDir) {
    return typeof sandboxOrRootDir === "string" ? new LocalSandbox(sandboxOrRootDir) : sandboxOrRootDir;
}
export function truncateHeadTail(text, maxChars = MAX_BASH_OUTPUT_CHARS) {
    if (text.length <= maxChars) {
        return text;
    }
    const headChars = Math.floor(maxChars * 0.2);
    const tailChars = maxChars - headChars;
    const omitted = text.length - headChars - tailChars;
    const head = text.slice(0, headChars);
    const tail = text.slice(text.length - tailChars);
    return `${head}\n... [truncated ${omitted} chars] ...\n${tail}`;
}
export function createBashTool(sandboxOrRootDir) {
    const sandbox = toSandbox(sandboxOrRootDir);
    return {
        name: "bash",
        description: "Run a shell command in the workspace directory.",
        parameters: {
            type: "object",
            properties: {
                command: { type: "string" },
                timeoutMs: { type: "number" },
            },
            required: ["command"],
        },
        executionMode: "sequential",
        async execute(_id, args, signal, onUpdate) {
            const command = String(args.command);
            const timeoutMs = args.timeoutMs ? Number(args.timeoutMs) : 15_000;
            try {
                const result = await sandbox.exec(command, timeoutMs, signal);
                const rawOutput = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
                const output = truncateHeadTail(rawOutput, MAX_BASH_OUTPUT_CHARS);
                const prefix = result.timedOut ? `[Timed out after ${timeoutMs}ms]\n` : "";
                const text = `${prefix}Exit code: ${result.exitCode}\n${output}`.trim();
                onUpdate?.({ content: [{ type: "text", text }] });
                return {
                    content: [{ type: "text", text }],
                    details: {
                        exitCode: result.exitCode,
                        stderr: truncateHeadTail(result.stderr, MAX_BASH_OUTPUT_CHARS),
                    },
                    isError: Boolean(result.timedOut) || result.exitCode !== 0,
                };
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
//# sourceMappingURL=bash.js.map