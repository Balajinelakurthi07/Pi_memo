import { EventStream } from "../core/event-stream.js";
import { isRetryableTransportError } from "../core/llm-boundary.js";
function toChatMessages(systemPrompt, messages, nativeOllama) {
    const out = [];
    if (systemPrompt) {
        out.push({ role: "system", content: systemPrompt });
    }
    for (const msg of messages) {
        if (msg.role === "system") {
            out.push({ role: "system", content: msg.content });
        }
        else if (msg.role === "user") {
            const text = typeof msg.content === "string"
                ? msg.content
                : msg.content.map((b) => b.text).join("\n");
            out.push({ role: "user", content: text });
        }
        else if (msg.role === "assistant") {
            const textParts = msg.content
                .filter((b) => b.type === "text")
                .map((b) => b.text)
                .join("");
            const toolCalls = msg.content
                .filter((b) => b.type === "toolCall")
                .map((tc) => ({
                ...(nativeOllama ? {} : { id: tc.id, type: "function" }),
                function: {
                    name: tc.name,
                    arguments: nativeOllama ? (tc.arguments ?? {}) : JSON.stringify(tc.arguments ?? {}),
                },
            }));
            out.push({
                role: "assistant",
                content: textParts || (nativeOllama ? "" : toolCalls.length > 0 ? null : ""),
                ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
            });
        }
        else if (msg.role === "toolResult") {
            const text = msg.content.map((b) => b.text).join("\n");
            out.push(nativeOllama
                ? { role: "tool", tool_name: msg.toolName, content: text }
                : { role: "tool", tool_call_id: msg.toolCallId, name: msg.toolName, content: text });
        }
    }
    return out;
}
export function createOpenAICompatStreamFn(config) {
    return async (modelRef, llmContext, options) => {
        const configuredBase = config.baseUrl.replace(/\/+$/, "");
        const host = configuredBase.replace(/\/v1$/, "");
        const nativeOllama = Boolean(config.useNativeOllamaWhenLocal && (configuredBase.includes("11434") || !configuredBase.endsWith("/v1")));
        const url = nativeOllama ? `${host}/api/chat` : `${configuredBase}/chat/completions`;
        const numCtx = Number(process.env.OLLAMA_NUM_CTX) || 16_384;
        const apiKey = options?.apiKey ?? (config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined);
        if (config.requiresApiKey && !apiKey) {
            throw new Error(`Missing API key for provider "${config.name}". Set ${config.apiKeyEnv ?? "the provider API key"}.`);
        }
        const tools = llmContext.tools?.map((t) => ({
            type: "function",
            function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
            },
        }));
        const suppressThinking = options?.reasoning === undefined || options?.reasoning === "off" || options?.reasoning === "minimal";
        const temperature = options?.temperature ?? 0;
        const body = nativeOllama
            ? {
                model: modelRef.id,
                messages: toChatMessages(llmContext.systemPrompt, llmContext.messages, true),
                ...(tools && tools.length > 0 ? { tools } : {}),
                ...(options?.responseSchema ? { format: options.responseSchema } : {}),
                stream: false,
                ...(suppressThinking ? { think: false } : {}),
                options: {
                    num_ctx: numCtx,
                    temperature,
                    ...(options?.seed !== undefined ? { seed: options.seed } : {}),
                },
            }
            : {
                model: modelRef.id,
                messages: toChatMessages(llmContext.systemPrompt, llmContext.messages, false),
                ...(tools && tools.length > 0 ? { tools } : {}),
                ...(options?.responseSchema
                    ? {
                        response_format: {
                            type: "json_schema",
                            json_schema: {
                                name: "structured_output",
                                strict: true,
                                schema: options.responseSchema,
                            },
                        },
                    }
                    : {}),
                temperature,
                ...(options?.seed !== undefined ? { seed: options.seed } : {}),
                stream: false,
            };
        const startedAt = Date.now();
        const backoffScheduleMs = [2_000, 5_000, 10_000];
        let response;
        let lastErr;
        for (let attempt = 0; attempt <= backoffScheduleMs.length; attempt++) {
            if (options?.signal?.aborted) {
                throw new Error("Request aborted");
            }
            const timeoutSignal = AbortSignal.timeout(120_000);
            const combinedSignal = options?.signal
                ? AbortSignal.any([options.signal, timeoutSignal])
                : timeoutSignal;
            try {
                const resp = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                    },
                    body: JSON.stringify(body),
                    signal: combinedSignal,
                });
                response = resp;
                if (resp.ok || (resp.status !== 502 && resp.status !== 503)) {
                    break;
                }
                const errText = await resp.text().catch(() => resp.statusText);
                lastErr = new Error(`${config.name} API error (${resp.status} ${resp.statusText}): ${errText}`);
            }
            catch (err) {
                lastErr = err;
                if (!isRetryableTransportError(err) || attempt >= backoffScheduleMs.length) {
                    throw err;
                }
            }
            if (attempt < backoffScheduleMs.length) {
                const delayMs = backoffScheduleMs[attempt];
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(resolve, delayMs);
                    options?.signal?.addEventListener("abort", () => {
                        clearTimeout(timer);
                        reject(new Error("Request aborted"));
                    }, { once: true });
                });
            }
        }
        if (!response) {
            throw lastErr ?? new Error(`${config.name} request failed`);
        }
        if (!response.ok) {
            if (lastErr instanceof Error) {
                throw lastErr;
            }
            const errText = await response.text().catch(() => response.statusText);
            throw new Error(`${config.name} API error (${response.status} ${response.statusText}): ${errText}`);
        }
        const json = (await response.json());
        const choice = json.choices?.[0];
        const msg = nativeOllama ? json.message : choice?.message;
        const finishReason = nativeOllama ? json.done_reason : choice?.finish_reason;
        const content = [];
        if (msg?.content) {
            content.push({ type: "text", text: msg.content });
        }
        const toolCalls = msg?.tool_calls ?? [];
        for (let i = 0; i < toolCalls.length; i++) {
            const tc = toolCalls[i];
            const rawArgs = tc.function?.arguments;
            let parsedArgs = {};
            let argumentsError;
            if (typeof rawArgs === "string") {
                try {
                    parsedArgs = rawArgs.trim() ? JSON.parse(rawArgs) : {};
                }
                catch (err) {
                    argumentsError = err instanceof Error ? err.message : String(err);
                }
            }
            else if (rawArgs && typeof rawArgs === "object") {
                parsedArgs = rawArgs;
            }
            content.push({
                type: "toolCall",
                id: tc.id || `${config.name}_tc_${Date.now()}_${i}`,
                name: tc.function?.name || "unknown",
                arguments: parsedArgs,
                ...(argumentsError ? { argumentsError } : {}),
            });
        }
        const inputTokens = nativeOllama ? (json.prompt_eval_count ?? 0) : (json.usage?.prompt_tokens ?? 0);
        const outputTokens = nativeOllama ? (json.eval_count ?? 0) : (json.usage?.completion_tokens ?? 0);
        const totalTokens = nativeOllama
            ? inputTokens + outputTokens
            : (json.usage?.total_tokens ?? inputTokens + outputTokens);
        const stopReason = toolCalls.length > 0 || finishReason === "tool_calls"
            ? "toolUse"
            : finishReason === "length"
                ? "length"
                : "stop";
        const assistantMessage = {
            role: "assistant",
            content,
            provider: modelRef.provider,
            model: modelRef.id,
            usage: {
                input: inputTokens,
                output: outputTokens,
                totalTokens,
            },
            stopReason,
            timestamp: Date.now(),
            durationMs: Date.now() - startedAt,
        };
        const stream = new EventStream((ev) => ev.type === "done" || ev.type === "error", (ev) => ev.type === "done"
            ? ev.message
            : ev.error);
        stream.push({ type: "start", partial: assistantMessage });
        stream.push({
            type: "done",
            reason: stopReason === "toolUse" ? "toolUse" : stopReason === "length" ? "length" : "stop",
            message: assistantMessage,
        });
        stream.end(assistantMessage);
        return stream;
    };
}
export function createOpenAICompatAdapter(config) {
    return {
        name: config.name,
        defaultModel: config.defaultModel,
        requiresApiKey: Boolean(config.requiresApiKey),
        getApiKey: () => (config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined),
        streamFn: createOpenAICompatStreamFn(config),
    };
}
//# sourceMappingURL=openai-compat.js.map