import assert from "node:assert/strict";
import { EventStream } from "../src/core/event-stream.js";
import {
	createRateLimitedStreamFn,
	getDefaultRateLimiter,
	RateLimiter,
} from "../src/core/llm-boundary.js";
import type { AssistantMessage, AssistantMessageEvent, StreamFn } from "../src/core/types.js";
import { createVerificationGate } from "../src/guards/verification-gate.js";

function okReply(text = "ok"): AssistantMessage {
	return {
		role: "assistant",
		provider: "google",
		model: "gemini-2.5-flash",
		content: [{ type: "text", text }],
		stopReason: "stop",
		usage: { input: 10, output: 5, totalTokens: 15 },
		timestamp: Date.now(),
	};
}

function makeStream(msg: AssistantMessage): EventStream<AssistantMessageEvent, AssistantMessage> {
	const stream = new EventStream<AssistantMessageEvent, AssistantMessage>(
		(ev) => ev.type === "done" || ev.type === "error",
		(ev) => (ev.type === "done" ? ev.message : (ev as Extract<AssistantMessageEvent, { type: "error" }>).error),
	);
	stream.push({ type: "start", partial: msg });
	stream.push({ type: "done", reason: "stop", message: msg });
	stream.end(msg);
	return stream;
}

async function main() {
	// 1. Default rate limiter buffer is 13 RPM
	const defaultLimiter = getDefaultRateLimiter();
	assert.equal(defaultLimiter.getMaxRequestsPerMinute(), 13);

	// 2. 16 rapid queued calls enforce sliding-window spacing without throwing 429
	const limiter = new RateLimiter({ maxRequestsPerMinute: 5, windowMs: 250 });
	let inFlight = 0;
	let completed = 0;
	let seenReasoning: string | undefined;

	const mockBase: StreamFn = async (_model, _ctx, opts) => {
		seenReasoning = opts.reasoning;
		inFlight++;
		assert.ok(inFlight <= 5, "Should never exceed window limit");
		inFlight--;
		completed++;
		return makeStream(okReply(`call-${completed}`));
	};

	const paced = createRateLimitedStreamFn(mockBase, { rateLimiter: limiter });
	const start = Date.now();
	await Promise.all(
		Array.from({ length: 16 }, (_, idx) =>
			paced(
				{ provider: "google", id: "gemini-2.5-flash" },
				{ systemPrompt: "sys", messages: [{ role: "user", content: `msg ${idx}`, timestamp: Date.now() }] },
				{},
			).then((s) => s.result()),
		),
	);
	const elapsed = Date.now() - start;
	assert.equal(completed, 16, "All 16 calls should complete");
	assert.ok(elapsed >= 650, `Expected >= 650ms spacing across 4 windows, got ${elapsed}ms`);
	assert.equal(seenReasoning, "minimal", "Google requests should default to minimal reasoning");
	console.log(`PASS [1/2]: 16 rapid calls paced cleanly in ${elapsed}ms without 429`);

	// 3. Retry with exponential backoff + Retry-After on 429/503
	let attempt = 0;
	const flakyBase: StreamFn = async () => {
		attempt++;
		if (attempt === 1) {
			const err = new Error("429 RESOURCE_EXHAUSTED: Retry-After: 0.05s") as Error & { status: number };
			err.status = 429;
			throw err;
		}
		if (attempt === 2) {
			const err = new Error("503 UNAVAILABLE") as Error & { status: number };
			err.status = 503;
			throw err;
		}
		return makeStream(okReply("recovered"));
	};

	const retryLimiter = new RateLimiter({ maxRequestsPerMinute: 100, windowMs: 1000 });
	const resilient = createRateLimitedStreamFn(flakyBase, {
		rateLimiter: retryLimiter,
		baseBackoffMs: 20,
		maxRetries: 5,
	});
	const resStream = await resilient(
		{ provider: "google", id: "gemini-2.5-flash" },
		{ systemPrompt: "sys", messages: [] },
		{},
	);
	const final = await resStream.result();
	assert.equal(attempt, 3);
	assert.equal((final.content[0] as { type: "text"; text: string }).text, "recovered");
	console.log("PASS [2/4]: Retry with backoff + Retry-After recovered from 429 and 503");

	// 4. Non-transient 404/401/403/400 fails fast in 1 request without retrying
	let nonTransientAttempts = 0;
	const notFoundBase: StreamFn = async () => {
		nonTransientAttempts++;
		const err = new Error('{"error":{"code":404,"status":"NOT_FOUND","message":"model not found"}}') as Error & {
			status: number;
		};
		err.status = 404;
		throw err;
	};
	const failFastFn = createRateLimitedStreamFn(notFoundBase, {
		rateLimiter: new RateLimiter({ maxRequestsPerMinute: 100, windowMs: 1000 }),
		baseBackoffMs: 10,
		maxRetries: 5,
	});
	await assert.rejects(
		() =>
			failFastFn(
				{ provider: "google", id: "gemini-2.5-flash" },
				{ systemPrompt: "sys", messages: [] },
				{},
			),
		/404/,
	);
	assert.equal(nonTransientAttempts, 1, "404 must fail fast in 1 request without retrying");
	console.log("PASS [3/4]: Non-transient 404 failed fast in 1 attempt");

	// 5. VerificationGate immediately returns { action: "end" } on stopReason === "error"
	const gate = createVerificationGate({ rootDir: process.cwd(), command: "exit 1" });
	const gateRes = await gate({
		message: { ...okReply(""), stopReason: "error", errorMessage: "429 quota exceeded" },
		toolResults: [],
		context: { systemPrompt: "", messages: [], tools: [] },
		newMessages: [],
	});
	assert.deepEqual(gateRes, { action: "end" });
	console.log("PASS [4/4]: VerificationGate ended immediately on stopReason === 'error'");
}

await main();
