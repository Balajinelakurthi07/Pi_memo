import { getModel, streamSimple } from "@mariozechner/pi-ai";
import type { StreamFn } from "../core/types.js";

export const piAiStreamFn: StreamFn = async (modelRef, llmContext, options) => {
	let resolvedModel = getModel(modelRef.provider as never, modelRef.id as never);
	if (!resolvedModel && modelRef.provider === "google") {
		const fallback = getModel("google" as never, "gemini-flash-latest" as never);
		if (fallback) {
			resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
		}
	}
	if (!resolvedModel) {
		throw new Error(`Unknown pi-ai model: ${modelRef.provider}/${modelRef.id}`);
	}

	const effectiveReasoning = options?.reasoning ?? "minimal";

	return streamSimple(
		resolvedModel,
		{
			systemPrompt: llmContext.systemPrompt,
			messages: llmContext.messages as never,
			tools: llmContext.tools as never,
		},
		{
			...(options?.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
			...(effectiveReasoning !== "off"
				? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
				: {}),
			...(options?.signal !== undefined ? { signal: options.signal } : {}),
		},
	) as unknown as Awaited<ReturnType<StreamFn>>;
};
