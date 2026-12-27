import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { assertSafeCommand, resolveContainedPath } from "./local-sandbox.js";
import type { Sandbox, SandboxExecResult } from "./types.js";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_CHARS = 256_000;

export interface DockerSandboxOptions {
	rootDir: string;
	image?: string;
}

export class DockerSandbox implements Sandbox {
	readonly kind = "docker" as const;
	readonly rootDir: string;
	readonly image: string;
	private containerId: string | null = null;

	constructor(options: DockerSandboxOptions) {
		this.rootDir = path.resolve(options.rootDir);
		this.image = options.image ?? "node:22-alpine";
	}

	private async ensureContainer(): Promise<string> {
		if (this.containerId) {
			return this.containerId;
		}
		const { stdout } = await execFileAsync("docker", [
			"run",
			"-d",
			"--rm",
			"--network",
			"none",
			"-v",
			`${this.rootDir}:/workspace`,
			"-w",
			"/workspace",
			this.image,
			"sleep",
			"infinity",
		]);
		const id = stdout.trim();
		if (!id) {
			throw new Error("Failed to launch Docker sandbox container: empty container ID");
		}
		this.containerId = id;
		return id;
	}

	async readFile(relPath: string): Promise<string> {
		const targetPath = resolveContainedPath(this.rootDir, relPath);
		return fs.readFile(targetPath, "utf-8");
	}

	async writeFile(relPath: string, content: string): Promise<void> {
		const targetPath = resolveContainedPath(this.rootDir, relPath);
		await fs.mkdir(path.dirname(targetPath), { recursive: true });
		await fs.writeFile(targetPath, content, "utf-8");
	}

	async exec(cmd: string, timeoutMs = 15_000, signal?: AbortSignal): Promise<SandboxExecResult> {
		assertSafeCommand(cmd);
		const containerId = await this.ensureContainer();

		return new Promise((resolve, reject) => {
			const child = spawn(
				"docker",
				[
					"exec",
					containerId,
					"sh",
					"-c",
					'if command -v bash >/dev/null 2>&1; then exec bash -o pipefail -c "$1"; else exec sh -c "$1"; fi',
					"_",
					cmd,
				],
				{
					stdio: ["ignore", "pipe", "pipe"],
				},
			);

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
				reject(new Error(`Docker exec error: ${err.message}`));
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
		if (!this.containerId) return;
		const id = this.containerId;
		this.containerId = null;
		try {
			await execFileAsync("docker", ["rm", "-f", id]);
		} catch {
			// Container may already be removed via --rm
		}
	}
}
