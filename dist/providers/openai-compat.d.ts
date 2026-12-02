import type { StreamFn } from "../core/types.js";
import type { LLMProviderAdapter } from "./types.js";
export interface OpenAICompatConfig {
    name: string;
    baseUrl: string;
    defaultModel: string;
    apiKeyEnv?: string;
    requiresApiKey?: boolean;
    /** Allow native Ollama /api/chat when talking to local Ollama (for num_ctx & think:false) */
    useNativeOllamaWhenLocal?: boolean;
}
export declare function createOpenAICompatStreamFn(config: OpenAICompatConfig): StreamFn;
export declare function createOpenAICompatAdapter(config: OpenAICompatConfig): LLMProviderAdapter;
//# sourceMappingURL=openai-compat.d.ts.map