import { getModel, streamSimple } from "@mariozechner/pi-ai";
export const piAiStreamFn = async (modelRef, llmContext, options) => {
    let resolvedModel = getModel(modelRef.provider, modelRef.id);
    if (!resolvedModel && modelRef.provider === "google") {
        const fallback = getModel("google", "gemini-flash-latest");
        if (fallback) {
            resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
        }
    }
    if (!resolvedModel) {
        throw new Error(`Unknown pi-ai model: ${modelRef.provider}/${modelRef.id}`);
    }
    const effectiveReasoning = options?.reasoning ?? "minimal";
    return streamSimple(resolvedModel, {
        systemPrompt: llmContext.systemPrompt,
        messages: llmContext.messages,
        tools: llmContext.tools,
    }, {
        ...(options?.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
        ...(effectiveReasoning !== "off"
            ? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
            : {}),
        ...(options?.signal !== undefined ? { signal: options.signal } : {}),
    });
};
//# sourceMappingURL=pi-ai-adapter.js.map