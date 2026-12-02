import { getModel, streamSimple } from "@mariozechner/pi-ai";
import type { StreamFn } from "../core/types.js";
import type { LLMProviderAdapter } from "./types.js";

const anthropicStreamFn: StreamFn = async (modelRef, llmContext, options) => {
	const apiKey = options?.apiKey ?? process.env.ANTHROPIC_API_KEY;
	if (!apiKey) {
		throw new Error("Missing ANTHROPIC_API_KEY for Anthropic provider.");
	}

	let resolvedModel = getModel("anthropic" as never, modelRef.id as never);
	if (!resolvedModel) {
		const fallback = getModel("anthropic" as never, "claude-3-5-haiku-latest" as never);
		if (fallback) {
			resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
		}
	}
	if (!resolvedModel) {
		throw new Error(`Unknown Anthropic model: ${modelRef.id}`);
	}

	const effectiveReasoning = options?.reasoning ?? "off";

	return streamSimple(
		resolvedModel,
		{
			systemPrompt: llmContext.systemPrompt,
			messages: llmContext.messages as never,
			tools: llmContext.tools as never,
		},
		{
			apiKey,
			...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
			...(effectiveReasoning !== "off"
				? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
				: {}),
			...(options?.signal !== undefined ? { signal: options.signal } : {}),
		},
	) as unknown as Awaited<ReturnType<StreamFn>>;
};

export const anthropicProvider: LLMProviderAdapter = {
	name: "anthropic",
	defaultModel: "claude-3-5-haiku-latest",
	requiresApiKey: true,
	getApiKey: () => process.env.ANTHROPIC_API_KEY,
	streamFn: anthropicStreamFn,
};
