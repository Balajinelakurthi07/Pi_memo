import type { AgentContext, AgentEventSink, AgentLoopConfig, AgentMessage, AssistantMessage, Message, StreamFn } from "./types.js";
export interface RateLimiterOptions {
    maxRequestsPerMinute?: number;
    windowMs?: number;
}
/**
 * Process-wide sliding-window rate limiter to keep Gemini requests under 15 RPM.
 */
export declare class RateLimiter {
    private maxRequests;
    private readonly windowMs;
    private timestamps;
    private queue;
    constructor(options?: RateLimiterOptions);
    setMaxRequestsPerMinute(rpm: number): void;
    getMaxRequestsPerMinute(): number;
    acquire(signal?: AbortSignal): Promise<void>;
}
export declare function getDefaultRateLimiter(): RateLimiter;
export declare function isRetryableTransportError(err: unknown): boolean;
export interface RateLimitedStreamOptions {
    rateLimiter?: RateLimiter;
    maxRetries?: number;
    baseBackoffMs?: number;
}
/**
 * Wraps a StreamFn with sliding-window rate limiting and exponential backoff + jitter on 429/503.
 */
export declare function createRateLimitedStreamFn(baseStreamFn: StreamFn, options?: RateLimitedStreamOptions): StreamFn;
export declare function defaultConvertToLlm(messages: AgentMessage[]): Message[];
export declare function streamAssistantResponse(context: AgentContext, config: AgentLoopConfig, signal: AbortSignal | undefined, emit: AgentEventSink, streamFn: StreamFn): Promise<AssistantMessage>;
export declare function createMockStreamFn(scriptedTurns: AssistantMessage[]): StreamFn;
//# sourceMappingURL=llm-boundary.d.ts.map