import type { StreamFn } from "../core/types.js";
export interface LLMProviderAdapter {
    readonly name: string;
    readonly defaultModel: string;
    readonly requiresApiKey: boolean;
    getApiKey(): string | undefined;
    streamFn: StreamFn;
}
//# sourceMappingURL=types.d.ts.map