import { getModel, streamSimple } from "@mariozechner/pi-ai";
import { createRateLimitedStreamFn, getDefaultRateLimiter } from "../core/llm-boundary.js";
import type { StreamFn } from "../core/types.js";
import type { LLMProviderAdapter } from "./types.js";

function sanitizeGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(schema)) {
		if (key === "$schema" || key === "additionalProperties") {
			continue;
		}
		if (Array.isArray(value)) {
			out[key] = value.map((item) =>
				item && typeof item === "object" && !Array.isArray(item)
					? sanitizeGeminiSchema(item as Record<string, unknown>)
					: item,
			);
		} else if (value && typeof value === "object") {
			out[key] = sanitizeGeminiSchema(value as Record<string, unknown>);
		} else {
			out[key] = value;
		}
	}
	return out;
}

const rawGoogleStreamFn: StreamFn = async (modelRef, llmContext, options) => {
	let resolvedModel = getModel("google" as never, modelRef.id as never);
	if (!resolvedModel) {
		const fallback = getModel("google" as never, "gemini-flash-latest" as never);
		if (fallback) {
			resolvedModel = { ...fallback, id: modelRef.id, name: modelRef.id };
		}
	}
	if (!resolvedModel) {
		throw new Error(`Unknown Google model: ${modelRef.id}`);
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
			...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
			...(effectiveReasoning !== "off"
				? { reasoning: effectiveReasoning === "max" ? "high" : effectiveReasoning }
				: {}),
			...(options?.signal !== undefined ? { signal: options.signal } : {}),
			...(options?.responseSchema !== undefined || options?.seed !== undefined
				? {
						onPayload: (payload: unknown) => {
							const p = payload as { config?: Record<string, unknown> };
							const nextConfig: Record<string, unknown> = { ...(p.config ?? {}) };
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
		},
	) as unknown as Awaited<ReturnType<StreamFn>>;
};

export const googleProvider: LLMProviderAdapter = {
	name: "google",
	defaultModel: "gemini-flash-latest",
	requiresApiKey: true,
	getApiKey: () => process.env.GEMINI_API_KEY,
	streamFn: createRateLimitedStreamFn(rawGoogleStreamFn, {
		rateLimiter: getDefaultRateLimiter(),
	}),
};
