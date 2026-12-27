import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { Sandbox, SandboxExecResult } from "./types.js";

const MAX_OUTPUT_CHARS = 256_000;

const BLOCKED_COMMAND_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
	{ pattern: /(?:^|[;&|\s])rm\s+-[^\n]*[rf][^\n]*\s+\/(?:\s|$|\*)/i, label: "rm -rf /" },
	{ pattern: /(?:^|[;&|\s])mkfs(?:\.\w+)?\b/i, label: "mkfs" },
	{ pattern: /(?:^|[;&|\s])sudo\b/i, label: "sudo" },
	{ pattern: /:\(\)\s*\{\s*:\|\s*:\s*&\s*\}\s*;\s*:/, label: "fork bomb" },
];

export function resolveContainedPath(rootDir: string, relPath: string): string {
	const normalizedRoot = path.resolve(rootDir);
	const targetPath = path.resolve(normalizedRoot, relPath);
	if (targetPath !== normalizedRoot && !targetPath.startsWith(normalizedRoot + path.sep)) {
		throw new Error(`Access denied: path "${relPath}" escapes sandbox root "${normalizedRoot}"`);
	}
	return targetPath;
}

export function assertSafeCommand(cmd: string): void {
	for (const { pattern, label } of BLOCKED_COMMAND_PATTERNS) {
		if (pattern.test(cmd)) {
			throw new Error(`Blocked destructive shell command pattern (${label}): ${cmd}`);
		}
	}
}

export class LocalSandbox implements Sandbox {
	readonly kind = "local" as const;
	readonly rootDir: string;

	constructor(rootDir: string) {
		this.rootDir = path.resolve(rootDir);
	}

	resolvePath(relPath: string): string {
		return resolveContainedPath(this.rootDir, relPath);
	}

	async readFile(relPath: string): Promise<string> {
		const targetPath = this.resolvePath(relPath);
		return fs.readFile(targetPath, "utf-8");
	}

	async writeFile(relPath: string, content: string): Promise<void> {
		const targetPath = this.resolvePath(relPath);
		await fs.mkdir(path.dirname(targetPath), { recursive: true });
		await fs.writeFile(targetPath, content, "utf-8");
	}

	async exec(cmd: string, timeoutMs = 15_000, signal?: AbortSignal): Promise<SandboxExecResult> {
		assertSafeCommand(cmd);

		return new Promise((resolve, reject) => {
			const child = spawn("bash", ["-o", "pipefail", "-c", cmd], {
				cwd: this.rootDir,
				stdio: ["ignore", "pipe", "pipe"],
			});

			let stdout = "";
			let stderr = "";
			let timedOut = false;

			child.stdout?.on("data", (chunk: Buffer) => {
				if (stdout.length < MAX_OUTPUT_CHARS) {
					stdout += chunk.toString("utf-8").slice(0, MAX_OUTPUT_CHARS - stdout.length);
				}
			});

			child.stderr?.on("data", (chunk: Buffer) => {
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

	async dispose(): Promise<void> {
		// No external resources to clean up for local sandbox.
	}
}
