import * as fs from "node:fs/promises";
import * as path from "node:path";
async function fileExists(targetPath) {
    try {
        await fs.access(targetPath);
        return true;
    }
    catch {
        return false;
    }
}
export function normalizeErrorSignature(rawError) {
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
export function createEpisodeRecorder(options) {
    const transitions = [];
    let pendingFailure = null;
    const afterToolCall = async ({ toolCall, args, result, isError, }) => {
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
        if (pendingFailure) {
            const recoveryAction = `${toolCall.name}(${JSON.stringify(args)})`;
            transitions.push({
                ...pendingFailure,
                recoveryAction,
                resolved: true,
            });
            pendingFailure = null;
        }
        return undefined;
    };
    async function detectRepoStack() {
        const stack = [];
        if (await fileExists(path.join(options.rootDir, "package.json"))) {
            stack.push("node");
        }
        if (await fileExists(path.join(options.rootDir, "tsconfig.json"))) {
            stack.push("typescript");
        }
        if ((await fileExists(path.join(options.rootDir, "pyproject.toml"))) ||
            (await fileExists(path.join(options.rootDir, "requirements.txt")))) {
            stack.push("python");
        }
        if (await fileExists(path.join(options.rootDir, "Cargo.toml"))) {
            stack.push("rust");
        }
        return stack;
    }
    async function finalize(outcome, totalTurns) {
        if (pendingFailure) {
            transitions.push({
                ...pendingFailure,
                resolved: false,
            });
            pendingFailure = null;
        }
        const entry = {
            id: `ep_${Date.now()}_${++episodeCounter}`,
            timestamp: Date.now(),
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
//# sourceMappingURL=episode-store.js.map