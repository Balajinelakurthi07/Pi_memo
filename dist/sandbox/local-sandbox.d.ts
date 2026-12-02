import type { Sandbox, SandboxExecResult } from "./types.js";
export declare function resolveContainedPath(rootDir: string, relPath: string): string;
export declare function assertSafeCommand(cmd: string): void;
export declare class LocalSandbox implements Sandbox {
    readonly kind: "local";
    readonly rootDir: string;
    constructor(rootDir: string);
    resolvePath(relPath: string): string;
    readFile(relPath: string): Promise<string>;
    writeFile(relPath: string, content: string): Promise<void>;
    exec(cmd: string, timeoutMs?: number, signal?: AbortSignal): Promise<SandboxExecResult>;
    dispose(): Promise<void>;
}
//# sourceMappingURL=local-sandbox.d.ts.map