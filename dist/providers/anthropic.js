import { getModel, streamSimple } from "@mariozechner/pi-ai";
const anthropicStreamFn = async (modelRef, llmContext, options) => {
    const apiKey = options?.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
        throw new Error("Missing ANTHROPIC_API_KEY for Anthropic provider.");
    }
    let resolvedModel = getModel("anthropic", modelRef.id);
    if (!resolvedModel) {
        const fallback = getModel("anthropic", "claude-3-5-haiku-latest");
        if (fallback) {
            resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
        }
    }
    if (!resolvedModel) {
        throw new Error(`Unknown Anthropic model: ${modelRef.id}`);
    }
    const effectiveReasoning = options?.reasoning ?? "off";
    return streamSimple(resolvedModel, {
        systemPrompt: llmContext.systemPrompt,
        messages: llmContext.messages,
        tools: llmContext.tools,
    }, {
        apiKey,
        ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(effectiveReasoning !== "off"
            ? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
            : {}),
        ...(options?.signal !== undefined ? { signal: options.signal } : {}),
    });
};
export const anthropicProvider = {
    name: "anthropic",
    defaultModel: "claude-3-5-haiku-latest",
    requiresApiKey: true,
    getApiKey: () => process.env.ANTHROPIC_API_KEY,
    streamFn: anthropicStreamFn,
};
//# sourceMappingURL=anthropic.js.map