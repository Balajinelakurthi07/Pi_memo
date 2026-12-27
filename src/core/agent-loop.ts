import { EventStream } from "./event-stream.js";
import { streamAssistantResponse } from "./llm-boundary.js";
import { executeToolCalls } from "./tool-runner.js";
import type {
	AgentContext,
	AgentEvent,
	AgentEventSink,
	AgentLoopConfig,
	AgentMessage,
	StreamFn,
	ToolCall,
	ToolResultMessage,
	TurnSnapshot,
} from "./types.js";

function createAgentStream(): EventStream<AgentEvent, AgentMessage[]> {
	return new EventStream<AgentEvent, AgentMessage[]>(
		(event) => event.type === "agent_end",
		(event) => (event.type === "agent_end" ? event.messages : []),
	);
}


export function agentLoop(
	prompts: AgentMessage[],
	context: AgentContext,
	config: AgentLoopConfig,
	signal: AbortSignal | undefined,
	streamFn: StreamFn,
): EventStream<AgentEvent, AgentMessage[]> {
	const stream = createAgentStream();

	void runAgentLoop(
		prompts,
		context,
		config,
		async (event) => {
			stream.push(event);
		},
		signal,
		streamFn,
	)
		.then((messages) => {
			stream.end(messages);
		})
		.catch((err) => {
			const errorMsg: AgentMessage = {
				role: "assistant",
				content: [],
				provider: config.model.provider,
				model: config.model.id,
				usage: { input: 0, output: 0, totalTokens: 0 },
				stopReason: "error",
				errorMessage: err instanceof Error ? err.message : String(err),
				timestamp: Date.now(),
			};
			const fallbackMessages = [...context.messages, ...prompts, errorMsg];
			stream.push({ type: "message_start", message: errorMsg });
			stream.push({ type: "message_end", message: errorMsg });
			stream.push({ type: "agent_end", messages: fallbackMessages });
			stream.end(fallbackMessages);
		});

	return stream;
}

export function agentLoopContinue(
	context: AgentContext,
	config: AgentLoopConfig,
	signal: AbortSignal | undefined,
	streamFn: StreamFn,
): EventStream<AgentEvent, AgentMessage[]> {
	if (context.messages.length === 0) {
		throw new Error("Cannot continue: no messages in context");
	}
	if (context.messages[context.messages.length - 1].role === "assistant") {
		throw new Error("Cannot continue from message role: assistant");
	}

	const stream = createAgentStream();
	void runAgentLoopContinue(
		context,
		config,
		async (event) => {
			stream.push(event);
		},
		signal,
		streamFn,
	)
		.then((messages) => {
			stream.end(messages);
		})
		.catch((err) => {
			const errorMsg: AgentMessage = {
				role: "assistant",
				content: [],
				provider: config.model.provider,
				model: config.model.id,
				usage: { input: 0, output: 0, totalTokens: 0 },
				stopReason: "error",
				errorMessage: err instanceof Error ? err.message : String(err),
				timestamp: Date.now(),
			};
			const fallbackMessages = [...context.messages, errorMsg];
			stream.push({ type: "message_start", message: errorMsg });
			stream.push({ type: "message_end", message: errorMsg });
			stream.push({ type: "agent_end", messages: fallbackMessages });
			stream.end(fallbackMessages);
		});

	return stream;
}

export async function runAgentLoop(
	prompts: AgentMessage[],
	context: AgentContext,
	config: AgentLoopConfig,
	emit: AgentEventSink,
	signal: AbortSignal | undefined,
	streamFn: StreamFn,
): Promise<AgentMessage[]> {
	const newMessages: AgentMessage[] = [...prompts];
	const currentContext: AgentContext = {
		...context,
		messages: [...context.messages, ...prompts],
	};

	await emit({ type: "agent_start" });
	await emit({ type: "turn_start" });
	for (const prompt of prompts) {
		await emit({ type: "message_start", message: prompt });
		await emit({ type: "message_end", message: prompt });
	}

	await runLoop(currentContext, newMessages, config, signal, emit, streamFn);
	return newMessages;
}

export async function runAgentLoopContinue(
	context: AgentContext,
	config: AgentLoopConfig,
	emit: AgentEventSink,
	signal: AbortSignal | undefined,
	streamFn: StreamFn,
): Promise<AgentMessage[]> {
	const newMessages: AgentMessage[] = [];
	const currentContext: AgentContext = { ...context, messages: [...context.messages] };

	await emit({ type: "agent_start" });
	await emit({ type: "turn_start" });

	await runLoop(currentContext, newMessages, config, signal, emit, streamFn);
	return newMessages;
}

async function runLoop(
	initialContext: AgentContext,
	newMessages: AgentMessage[],
	initialConfig: AgentLoopConfig,
	signal: AbortSignal | undefined,
	emit: AgentEventSink,
	streamFn: StreamFn,
): Promise<void> {
	let currentContext = initialContext;
	let config = initialConfig;
	let lastCompletedTurn: TurnSnapshot | undefined;
	let explicitContinuation = false;
	let turnCount = 1;
	let pendingMessages: AgentMessage[] = (await config.getSteeringMessages?.()) || [];

	// Outer loop: checks follow-ups & explicit continuations when inner loop finishes
	while (true) {
		let hasMoreToolCalls = true;

		// Inner loop: runs turns while tool calls or steering messages exist
		while (hasMoreToolCalls || pendingMessages.length > 0) {
			let preparedMessages: AgentMessage[] = [];

			// Step 1 (Turn 2+ prep)
			if (lastCompletedTurn) {
				if (config.maxTurns !== undefined && turnCount >= config.maxTurns) {
					await emit({ type: "agent_end", messages: newMessages });
					return;
				}
				turnCount++;

				const next = await config.prepareNextTurn?.(lastCompletedTurn);
				if (next?.context) currentContext = next.context;
				if (next?.messages) preparedMessages = next.messages;
				if (next?.model || next?.thinkingLevel) {
					config = {
						...config,
						...(next.model ? { model: next.model } : {}),
						...(next.thinkingLevel ? { reasoning: next.thinkingLevel } : {}),
					};
				}

				explicitContinuation = false;
				if (pendingMessages.length === 0) {
					pendingMessages = (await config.getSteeringMessages?.()) || [];
				}
				await emit({ type: "turn_start" });
			}

			// Step 2 (Flush prepared + steering messages)
			for (const msg of [...preparedMessages, ...pendingMessages]) {
				await emit({ type: "message_start", message: msg });
				await emit({ type: "message_end", message: msg });
				currentContext.messages.push(msg);
				newMessages.push(msg);
			}
			pendingMessages = [];

			// Step 3 (Request hook & LLM call)
			const reqOverride = await config.prepareRequest?.(
				{ context: currentContext, model: config.model, thinkingLevel: config.reasoning ?? "off" },
				signal,
			);
			const activeContext = reqOverride?.context ?? currentContext;
			const activeConfig: AgentLoopConfig = {
				...config,
				...(reqOverride?.model ? { model: reqOverride.model } : {}),
				...(reqOverride?.thinkingLevel ? { reasoning: reqOverride.thinkingLevel } : {}),
			};

			const message = await streamAssistantResponse(activeContext, activeConfig, signal, emit, streamFn);
			newMessages.push(message);

			if (message.stopReason === "error" || message.stopReason === "aborted") {
				await config.finishTurn?.({ message, toolResults: [], context: currentContext, newMessages }, signal);
				await emit({ type: "turn_end", message, toolResults: [] });
				await emit({ type: "agent_end", messages: newMessages });
				return;
			}

			// Step 4 (Tool calls)
			const toolCalls = message.content.filter((c): c is ToolCall => c.type === "toolCall");
			let toolResults: ToolResultMessage[] = [];
			hasMoreToolCalls = false;

			if (toolCalls.length > 0) {
				if (message.stopReason === "length") {
					toolResults = toolCalls.map((tc) => ({
						role: "toolResult",
						toolCallId: tc.id,
						toolName: tc.name,
						content: [{ type: "text", text: "Error: Assistant response truncated due to max tokens." }],
						isError: true,
						timestamp: Date.now(),
					}));
					for (const tr of toolResults) {
						await emit({ type: "message_start", message: tr });
						await emit({ type: "message_end", message: tr });
						currentContext.messages.push(tr);
						newMessages.push(tr);
					}
				} else {
					const batch = await executeToolCalls(currentContext, message, config, signal, emit);
					toolResults = batch.messages;
					currentContext.messages.push(...toolResults);
					newMessages.push(...toolResults);
					hasMoreToolCalls = !batch.terminate;
				}
			}

			// Step 5 (Finish turn & route)
			lastCompletedTurn = { message, toolResults, context: currentContext, newMessages };
			const decision = await config.finishTurn?.(lastCompletedTurn, signal);
			if (decision?.messages) {
				newMessages.push(...decision.messages);
				currentContext.messages.push(...decision.messages);

				await emit({
				type: "message_start",
				message: decision.messages[0],
			}
		   )

		    await emit({type:"message_end",message:decision.messages[0]})
			}
			

		  
			await emit({ type: "turn_end", message, toolResults });

			if (decision?.action === "end") {
				await emit({ type: "agent_end", messages: newMessages });
				return;
			}

			explicitContinuation = decision?.action === "continue";
			pendingMessages = (await config.getSteeringMessages?.()) || [];
			if (hasMoreToolCalls || pendingMessages.length > 0) {
				explicitContinuation = false;
			}
		}

		// Step 6 (Outer loop checks)
		const followUps = (await config.getFollowUpMessages?.()) || [];
		if (followUps.length > 0) {
			pendingMessages = followUps;
			explicitContinuation = false;
			continue;
		}
		if (explicitContinuation) {
			explicitContinuation = false;
			continue;
		}
		break;
	}

	await emit({ type: "agent_end", messages: newMessages });
}