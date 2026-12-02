import { anthropicProvider } from "./anthropic.js";
import { googleProvider } from "./google.js";
import { createOpenAICompatAdapter } from "./openai-compat.js";
const providers = {
    ollama: createOpenAICompatAdapter({
        name: "ollama",
        baseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
        defaultModel: "qwen2.5:7b",
        requiresApiKey: false,
        useNativeOllamaWhenLocal: true,
    }),
    openai: createOpenAICompatAdapter({
        name: "openai",
        baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
        apiKeyEnv: "OPENAI_API_KEY",
        defaultModel: "gpt-4o-mini",
        requiresApiKey: true,
    }),
    "openai-compat": createOpenAICompatAdapter({
        name: "openai-compat",
        baseUrl: process.env.OPENAI_COMPAT_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
        apiKeyEnv: "OPENAI_API_KEY",
        defaultModel: "gpt-4o-mini",
        requiresApiKey: false,
    }),
    groq: createOpenAICompatAdapter({
        name: "groq",
        baseUrl: "https://api.groq.com/openai/v1",
        apiKeyEnv: "GROQ_API_KEY",
        defaultModel: "llama-3.3-70b-versatile",
        requiresApiKey: true,
    }),
    openrouter: createOpenAICompatAdapter({
        name: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKeyEnv: "OPENROUTER_API_KEY",
        defaultModel: "openai/gpt-4o-mini",
        requiresApiKey: true,
    }),
    google: googleProvider,
    anthropic: anthropicProvider,
};
export function getProvider(name) {
    const key = name.trim().toLowerCase();
    const adapter = providers[key];
    if (!adapter) {
        throw new Error(`Unknown provider "${name}". Supported providers: ${Object.keys(providers).join(", ")}`);
    }
    return adapter;
}
export function listProviders() {
    return Object.keys(providers);
}
//# sourceMappingURL=registry.js.map