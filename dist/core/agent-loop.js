import { EventStream } from "./event-stream.js";
import { streamAssistantResponse } from "./llm-boundary.js";
import { executeToolCalls } from "./tool-runner.js";
function createAgentStream() {
    return new EventStream((event) => event.type === "agent_end", (event) => (event.type === "agent_end" ? event.messages : []));
}
export function agentLoop(prompts, context, config, signal, streamFn) {
    const stream = createAgentStream();
    void runAgentLoop(prompts, context, config, async (event) => {
        stream.push(event);
    }, signal, streamFn).then((messages) => {
        stream.end(messages);
    });
    return stream;
}
export function agentLoopContinue(context, config, signal, streamFn) {
    if (context.messages.length === 0) {
        throw new Error("Cannot continue: no messages in context");
    }
    if (context.messages[context.messages.length - 1].role === "assistant") {
        throw new Error("Cannot continue from message role: assistant");
    }
    const stream = createAgentStream();
    void runAgentLoopContinue(context, config, async (event) => {
        stream.push(event);
    }, signal, streamFn).then((messages) => {
        stream.end(messages);
    });
    return stream;
}
export async function runAgentLoop(prompts, context, config, emit, signal, streamFn) {
    const newMessages = [...prompts];
    const currentContext = {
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
export async function runAgentLoopContinue(context, config, emit, signal, streamFn) {
    const newMessages = [];
    const currentContext = { ...context, messages: [...context.messages] };
    await emit({ type: "agent_start" });
    await emit({ type: "turn_start" });
    await runLoop(currentContext, newMessages, config, signal, emit, streamFn);
    return newMessages;
}
async function runLoop(initialContext, newMessages, initialConfig, signal, emit, streamFn) {
    let currentContext = initialContext;
    let config = initialConfig;
    let lastCompletedTurn;
    let explicitContinuation = false;
    let turnCount = 1;
    let pendingMessages = (await config.getSteeringMessages?.()) || [];
    // Outer loop: checks follow-ups & explicit continuations when inner loop finishes
    while (true) {
        let hasMoreToolCalls = true;
        // Inner loop: runs turns while tool calls or steering messages exist
        while (hasMoreToolCalls || pendingMessages.length > 0) {
            let preparedMessages = [];
            // Step 1 (Turn 2+ prep)
            if (lastCompletedTurn) {
                if (config.maxTurns !== undefined && turnCount >= config.maxTurns) {
                    await emit({ type: "agent_end", messages: newMessages });
                    return;
                }
                turnCount++;
                const next = await config.prepareNextTurn?.(lastCompletedTurn);
                if (next?.context)
                    currentContext = next.context;
                if (next?.messages)
                    preparedMessages = next.messages;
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
            const reqOverride = await config.prepareRequest?.({ context: currentContext, model: config.model, thinkingLevel: config.reasoning ?? "off" }, signal);
            const activeContext = reqOverride?.context ?? currentContext;
            const activeConfig = {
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
            const toolCalls = message.content.filter((c) => c.type === "toolCall");
            let toolResults = [];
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
                }
                else {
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
                });
                await emit({ type: "message_end", message: decision.messages[0] });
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
//# sourceMappingURL=agent-loop.js.map