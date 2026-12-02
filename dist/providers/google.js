import { getModel, streamSimple } from "@mariozechner/pi-ai";
import { createRateLimitedStreamFn, getDefaultRateLimiter } from "../core/llm-boundary.js";
function sanitizeGeminiSchema(schema) {
    const out = {};
    for (const [key, value] of Object.entries(schema)) {
        if (key === "$schema" || key === "additionalProperties") {
            continue;
        }
        if (Array.isArray(value)) {
            out[key] = value.map((item) => item && typeof item === "object" && !Array.isArray(item)
                ? sanitizeGeminiSchema(item)
                : item);
        }
        else if (value && typeof value === "object") {
            out[key] = sanitizeGeminiSchema(value);
        }
        else {
            out[key] = value;
        }
    }
    return out;
}
const rawGoogleStreamFn = async (modelRef, llmContext, options) => {
    let resolvedModel = getModel("google", modelRef.id);
    if (!resolvedModel) {
        const fallback = getModel("google", "gemini-flash-latest");
        if (fallback) {
            resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
        }
    }
    if (!resolvedModel) {
        throw new Error(`Unknown Google model: ${modelRef.id}`);
    }
    const effectiveReasoning = options?.reasoning ?? "minimal";
    return streamSimple(resolvedModel, {
        systemPrompt: llmContext.systemPrompt,
        messages: llmContext.messages,
        tools: llmContext.tools,
    }, {
        ...(options?.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
        ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(effectiveReasoning !== "off"
            ? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
            : {}),
        ...(options?.signal !== undefined ? { signal: options.signal } : {}),
        ...(options?.responseSchema !== undefined || options?.seed !== undefined
            ? {
                onPayload: (payload) => {
                    const p = payload;
                    const nextConfig = { ...(p.config ?? {}) };
                    if (options.responseSchema) {
                        nextConfig.responseMimeType = "application/json";
                        nextConfig.responseSchema = sanitizeGeminiSchema(options.responseSchema);
                    }
                    if (options.seed !== undefined) {
                        nextConfig.seed = options.seed;
                    }
                    return { ...p, config: nextConfig };
                },
            }
            : {}),
    });
};
export const googleProvider = {
    name: "google",
    defaultModel: "gemini-flash-latest",
    requiresApiKey: true,
    getApiKey: () => process.env.GEMINI_API_KEY,
    streamFn: createRateLimitedStreamFn(rawGoogleStreamFn, {
        rateLimiter: getDefaultRateLimiter(),
    }),
};
//# sourceMappingURL=google.js.map