import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
const MAX_OUTPUT_CHARS = 256_000;
const BLOCKED_COMMAND_PATTERNS = [
    { pattern: /(?:^|[;&|\s])rm\s+-[^\n]*[rf][^\n]*\s+\/(?:\s|$|\*)/i, label: "rm -rf /" },
    { pattern: /(?:^|[;&|\s])mkfs(?:\.\w+)?\b/i, label: "mkfs" },
    { pattern: /(?:^|[;&|\s])sudo\b/i, label: "sudo" },
    { pattern: /:\(\)\s*\{\s*:\|\s*:\s*&\s*\}\s*;\s*:/, label: "fork bomb" },
];
export function resolveContainedPath(rootDir, relPath) {
    const normalizedRoot = path.resolve(rootDir);
    const targetPath = path.resolve(normalizedRoot, relPath);
    if (targetPath !== normalizedRoot && !targetPath.startsWith(normalizedRoot + path.sep)) {
        throw new Error(`Access denied: path "${relPath}" escapes sandbox root "${normalizedRoot}"`);
    }
    return targetPath;
}
export function assertSafeCommand(cmd) {
    for (const { pattern, label } of BLOCKED_COMMAND_PATTERNS) {
        if (pattern.test(cmd)) {
            throw new Error(`Blocked destructive shell command pattern (${label}): ${cmd}`);
        }
    }
}
export class LocalSandbox {
    kind = "local";
    rootDir;
    constructor(rootDir) {
        this.rootDir = path.resolve(rootDir);
    }
    resolvePath(relPath) {
        return resolveContainedPath(this.rootDir, relPath);
    }
    async readFile(relPath) {
        const targetPath = this.resolvePath(relPath);
        return fs.readFile(targetPath, "utf-8");
    }
    async writeFile(relPath, content) {
        const targetPath = this.resolvePath(relPath);
        await fs.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.writeFile(targetPath, content, "utf-8");
    }
    async exec(cmd, timeoutMs = 15_000, signal) {
        assertSafeCommand(cmd);
        return new Promise((resolve, reject) => {
            const child = spawn(cmd, {
                cwd: this.rootDir,
                shell: true,
                stdio: ["ignore", "pipe", "pipe"],
            });
            let stdout = "";
            let stderr = "";
            let timedOut = false;
            child.stdout?.on("data", (chunk) => {
                if (stdout.length < MAX_OUTPUT_CHARS) {
                    stdout += chunk.toString("utf-8").slice(0, MAX_OUTPUT_CHARS - stdout.length);
                }
            });
            child.stderr?.on("data", (chunk) => {
                if (stderr.length < MAX_OUTPUT_CHARS) {
                    stderr += chunk.toString("utf-8").slice(0, MAX_OUTPUT_CHARS - stderr.length);
                }
            });
            const timer = setTimeout(() => {
                timedOut = true;
                child.kill("SIGTERM");
            }, timeoutMs);
            const onAbort = () => child.kill("SIGTERM");
            signal?.addEventListener("abort", onAbort, { once: true });
            child.on("error", (err) => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
                reject(new Error(`Spawn error: ${err.message}`));
            });
            child.on("close", (code) => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
                resolve({
                    exitCode: code ?? -1,
                    stdout,
                    stderr,
                    timedOut,
                });
            });
        });
    }
    async dispose() {
        // No external resources to clean up for local sandbox.
    }
}
//# sourceMappingURL=local-sandbox.js.map