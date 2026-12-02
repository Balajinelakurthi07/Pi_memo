export interface SandboxExecResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    timedOut?: boolean;
}
export interface Sandbox {
    readonly kind: "local" | "docker";
    readonly rootDir: string;
    exec(cmd: string, timeoutMs?: number, signal?: AbortSignal): Promise<SandboxExecResult>;
    readFile(relPath: string): Promise<string>;
    writeFile(relPath: string, content: string): Promise<void>;
    dispose(): Promise<void>;
}
//# sourceMappingURL=types.d.ts.map