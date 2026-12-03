import { EventStream } from "./event-stream.js";
/**
 * Process-wide sliding-window rate limiter to keep Gemini requests under 15 RPM.
 */
export class RateLimiter {
    maxRequests;
    windowMs;
    timestamps = [];
    queue = Promise.resolve();
    constructor(options = {}) {
        this.maxRequests = options.maxRequestsPerMinute ?? (Number(process.env.GEMINI_RPM) || 13);
        this.windowMs = options.windowMs ?? 60_000;
    }
    setMaxRequestsPerMinute(rpm) {
        if (Number.isFinite(rpm) && rpm > 0) {
            this.maxRequests = Math.floor(rpm);
        }
    }
    getMaxRequestsPerMinute() {
        return this.maxRequests;
    }
    async acquire(signal) {
        const prev = this.queue;
        let release;
        this.queue = new Promise((resolve) => {
            release = resolve;
        });
        await prev;
        try {
            while (true) {
                if (signal?.aborted) {
                    throw new Error("Request aborted while waiting for rate limiter");
                }
                const now = Date.now();
                this.timestamps = this.timestamps.filter((t) => now - t < this.windowMs);
                if (this.timestamps.length < this.maxRequests) {
                    this.timestamps.push(now);
                    return;
                }
                const oldest = this.timestamps[0];
                const waitMs = Math.max(10, this.windowMs - (now - oldest) + 15);
                await sleepWithSignal(waitMs, signal);
            }
        }
        finally {
            release();
        }
    }
}
let defaultRateLimiter;
export function getDefaultRateLimiter() {
    if (!defaultRateLimiter) {
        defaultRateLimiter = new RateLimiter();
    }
    return defaultRateLimiter;
}
function sleepWithSignal(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new Error("Aborted"));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new Error("Aborted"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
function extractErrorMessage(err) {
    if (err instanceof Error) {
        const cause = err.cause;
        if (cause) {
            const causeMsg = cause instanceof Error ? `${cause.message} ${cause.code ?? ""}` : String(cause);
            return `${err.message} (${causeMsg.trim()})`;
        }
        return err.message;
    }
    if (typeof err === "string")
        return err;
    return JSON.stringify(err ?? "");
}
function isNonTransientClientError(err) {
    const msg = extractErrorMessage(err);
    const status = err?.status ?? err?.code;
    if (status === 400 || status === 401 || status === 403 || status === 404)
        return true;
    return /"code"\s*:\s*(?:400|401|403|404)\b|\b(?:400|401|403|404)\s+(?:BAD_REQUEST|UNAUTHORIZED|FORBIDDEN|NOT_FOUND|INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED)\b|"(?:NOT_FOUND|PERMISSION_DENIED|UNAUTHENTICATED|INVALID_ARGUMENT)"/i.test(msg);
}
export function isRetryableTransportError(err) {
    if (isNonTransientClientError(err))
        return false;
    const msg = extractErrorMessage(err);
    const code = err?.code ??
        err?.cause?.code ?? "";
    if (code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ECONNREFUSED" || code === "EPIPE") {
        return true;
    }
    return /fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|UND_ERR_|socket hang up|TimeoutError/i.test(msg);
}
function isRetryableQuotaError(err) {
    if (isNonTransientClientError(err))
        return false;
    if (isRetryableTransportError(err))
        return true;
    const msg = extractErrorMessage(err);
    const status = err?.status ?? err?.code;
    if (status === 429 || status === 503)
        return true;
    return /\b(429|503)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|rate\s*limit|too many requests|quota/i.test(msg);
}
function parseRetryAfterMs(err) {
    if (!err || typeof err !== "object")
        return undefined;
    const anyErr = err;
    let rawHeader = anyErr.retryAfter;
    if (rawHeader === undefined && anyErr.headers) {
        if (typeof anyErr.headers.get === "function") {
            rawHeader = anyErr.headers.get("retry-after");
        }
        else {
            const record = anyErr.headers;
            rawHeader = record["retry-after"] ?? record["Retry-After"];
        }
    }
    if (rawHeader !== undefined && rawHeader !== null) {
        const num = Number(rawHeader);
        if (Number.isFinite(num) && num > 0) {
            return num * 1000;
        }
        const dateMs = Date.parse(String(rawHeader));
        if (Number.isFinite(dateMs)) {
            return Math.max(0, dateMs - Date.now());
        }
    }
    if (typeof anyErr.message === "string") {
        const match = anyErr.message.match(/retry[- ]after[:\s]+(\d+(?:\.\d+)?)\s*(s|ms)?/i);
        if (match) {
            const val = Number(match[1]);
            const unit = (match[2] ?? "s").toLowerCase();
            return unit === "ms" ? val : val * 1000;
        }
    }
    return undefined;
}
/**
 * Wraps a StreamFn with sliding-window rate limiting and exponential backoff + jitter on 429/503.
 */
export function createRateLimitedStreamFn(baseStreamFn, options = {}) {
    const limiter = options.rateLimiter ?? getDefaultRateLimiter();
    const maxRetries = options.maxRetries ?? 5;
    const baseBackoffMs = options.baseBackoffMs ?? 1000;
    return async (model, context, streamOptions) => {
        const effectiveOptions = model.provider === "google" && streamOptions.reasoning === undefined
            ? { ...streamOptions, reasoning: "minimal" }
            : streamOptions;
        let attempt = 0;
        while (true) {
            // Acquire one rate-limiter slot per actual HTTP request attempt (including retries)
            await limiter.acquire(effectiveOptions.signal);
            try {
                const stream = await baseStreamFn(model, context, effectiveOptions);
                // Buffer/inspect initial stream events so 429/503 returned as stream error events can be retried
                const bufferedEvents = [];
                let retryableErrMsg;
                for await (const ev of stream) {
                    bufferedEvents.push(ev);
                    if (ev.type === "error") {
                        const errPayload = ev.error.errorMessage ?? ev.reason;
                        if (isNonTransientClientError(errPayload)) {
                            console.error(`[LLM API Error] ${extractErrorMessage(errPayload)}`);
                        }
                        else if (isRetryableQuotaError(errPayload)) {
                            retryableErrMsg = errPayload;
                        }
                        break;
                    }
                    if (ev.type === "done") {
                        break;
                    }
                }
                if (retryableErrMsg && attempt < maxRetries) {
                    throw new Error(retryableErrMsg);
                }
                const finalMessage = await stream.result();
                if (finalMessage.stopReason === "error" || finalMessage.stopReason === "aborted") {
                    const errMsg = finalMessage.errorMessage ?? "";
                    if (isNonTransientClientError(errMsg)) {
                        if (!bufferedEvents.some((e) => e.type === "error")) {
                            console.error(`[LLM API Error] ${errMsg}`);
                        }
                    }
                    else if (isRetryableQuotaError(errMsg) && attempt < maxRetries) {
                        throw new Error(errMsg || "429 RESOURCE_EXHAUSTED");
                    }
                }
                const replayStream = new EventStream((ev) => ev.type === "done" || ev.type === "error", (ev) => ev.type === "done"
                    ? ev.message
                    : ev.error);
                for (const ev of bufferedEvents) {
                    replayStream.push(ev);
                }
                replayStream.end(finalMessage);
                return replayStream;
            }
            catch (err) {
                if (isNonTransientClientError(err)) {
                    console.error(`[LLM API Error] ${extractErrorMessage(err)}`);
                    throw err;
                }
                if (!isRetryableQuotaError(err) || attempt >= maxRetries) {
                    console.error(`[LLM API Error] ${extractErrorMessage(err)}`);
                    throw err;
                }
                attempt++;
                const transportDelays = [2_000, 5_000, 10_000];
                const retryAfter = parseRetryAfterMs(err);
                const expDelay = isRetryableTransportError(err)
                    ? (transportDelays[attempt - 1] ?? 10_000)
                    : baseBackoffMs * 2 ** (attempt - 1);
                const jitter = Math.floor(Math.random() * 250);
                const waitMs = Math.max(retryAfter ?? 0, expDelay) + jitter;
                await sleepWithSignal(waitMs, effectiveOptions.signal);
            }
        }
    };
}
// 1. Border filter: strips harness-only messages before sending to provider
export function defaultConvertToLlm(messages) {
    return messages.filter((m) => m.role !== "compaction" && m.role !== "memory");
}
// 2. Main boundary function called once per turn by runLoop
export async function streamAssistantResponse(context, config, signal, emit, streamFn) {
    // Step A: Transform & convert context at the LLM boundary (without mutating context.messages)
    let rawMessages = context.messages;
    if (config.transformContext) {
        rawMessages = await config.transformContext(rawMessages, signal);
    }
    const messages = await config.convertToLlm(rawMessages);
    const effectiveReasoning = config.reasoning ?? (config.model.provider === "google" ? "minimal" : undefined);
    // Step B: Call streamFn and await the stream handle
    const response = await streamFn(config.model, { systemPrompt: context.systemPrompt, messages, tools: context.tools }, { apiKey: config.apiKey, reasoning: effectiveReasoning, signal });
    // Step C: Track partial streaming state
    let addedPartial = false;
    let partialMessage = null;
    const finalize = async () => {
        const finalMessage = await response.result();
        finalMessage.thinkingLevel = effectiveReasoning ?? "off";
        if (addedPartial) {
            context.messages[context.messages.length - 1] = finalMessage;
        }
        else {
            context.messages.push(finalMessage);
            await emit({ type: "message_start", message: finalMessage });
        }
        await emit({ type: "message_end", message: finalMessage });
        return finalMessage;
    };
    // Step D: Consume live chunks from the provider stream
    for await (const event of response) {
        switch (event.type) {
            case "start":
                addedPartial = true;
                partialMessage = { ...event.partial };
                context.messages.push(partialMessage);
                await emit({ type: "message_start", message: partialMessage });
                break;
            case "text_delta":
            case "thinking_delta":
            case "toolcall_delta":
            case "toolcall_end":
                if (partialMessage) {
                    partialMessage = { ...event.partial };
                    context.messages[context.messages.length - 1] = partialMessage;
                    await emit({ type: "message_update", assistantMessageEvent: event, message: partialMessage });
                }
                break;
            case "done":
            case "error":
                return finalize();
        }
    }
    // Step E: Fallback if stream closed without emitting "done" or "error"
    return finalize();
}
// 3. Deterministic mock StreamFn for Phase 1 smoke tests (no API key needed)
export function createMockStreamFn(scriptedTurns) {
    let turnIndex = 0;
    return async (_model, _llmContext, _options) => {
        const reply = scriptedTurns[turnIndex++] ?? scriptedTurns[scriptedTurns.length - 1];
        const stream = new EventStream((ev) => ev.type === "done" || ev.type === "error", (ev) => (ev.type === "done" ? ev.message : ev.error));
        stream.push({ type: "start", partial: reply });
        if (reply?.stopReason === "error" || reply?.stopReason === "aborted") {
            stream.push({ type: "error", reason: reply?.stopReason, error: reply });
        }
        else {
            stream.push({
                type: "done",
                reason: reply?.stopReason === "toolUse" ? "toolUse" : "stop",
                message: reply,
            });
        }
        stream.end(reply);
        return stream;
    };
}
//# sourceMappingURL=llm-boundary.js.map