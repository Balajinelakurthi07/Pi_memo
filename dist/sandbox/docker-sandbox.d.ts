import type { Sandbox, SandboxExecResult } from "./types.js";
export interface DockerSandboxOptions {
    rootDir: string;
    image?: string;
}
export declare class DockerSandbox implements Sandbox {
    readonly kind: "docker";
    readonly rootDir: string;
    readonly image: string;
    private containerId;
    constructor(options: DockerSandboxOptions);
    private ensureContainer;
    readFile(relPath: string): Promise<string>;
    writeFile(relPath: string, content: string): Promise<void>;
    exec(cmd: string, timeoutMs?: number, signal?: AbortSignal): Promise<SandboxExecResult>;
    dispose(): Promise<void>;
}
//# sourceMappingURL=docker-sandbox.d.ts.map