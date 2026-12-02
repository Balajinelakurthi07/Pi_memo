function extractText(msg) {
    return msg.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n");
}
function makeTextResult(original, text) {
    return {
        ...original,
        content: [{ type: "text", text }],
    };
}
export function elideStaleToolOutputs(messages, options = {}) {
    const keepRecentTurns = options.keepRecentTurns ?? 4;
    const maxLines = options.maxLinesBeforeElide ?? 30;
    // 1. Find cutoffIndex so the last `keepRecentTurns` assistant turns (and their results) stay intact
    let cutoffIndex = 0;
    let assistantTurnsSeen = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "assistant") {
            assistantTurnsSeen++;
            if (assistantTurnsSeen === keepRecentTurns) {
                cutoffIndex = i;
                break;
            }
        }
    }
    // 2. Map toolCallId -> { name, args } and track the latest index where each file path was touched
    const callsById = new Map();
    const latestTouchByPath = new Map();
    for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        if (msg.role === "assistant") {
            for (const block of msg.content) {
                if (block.type === "toolCall") {
                    callsById.set(block.id, { name: block.name, args: block.arguments });
                    const filePath = block.arguments.path;
                    if (typeof filePath === "string" &&
                        (block.name === "read" || block.name === "write" || block.name === "edit")) {
                        latestTouchByPath.set(filePath, i);
                    }
                }
            }
        }
    }
    // 3. Elide stale reads and long bash/grep outputs strictly before `cutoffIndex`
    let savedChars = 0;
    const resultMessages = messages.map((msg, index) => {
        if (index >= cutoffIndex || msg.role !== "toolResult") {
            return msg;
        }
        const toolMsg = msg;
        const originalText = extractText(toolMsg);
        if (originalText.startsWith("[Elided ")) {
            return msg;
        }
        const meta = callsById.get(toolMsg.toolCallId);
        const toolName = meta?.name ?? toolMsg.toolName;
        const filePath = typeof meta?.args.path === "string" ? meta.args.path : undefined;
        // Rule A: Stale `read` superseded by a later read/write/edit on the same path
        if (toolName === "read" && filePath) {
            const latestIndex = latestTouchByPath.get(filePath) ?? -1;
            if (latestIndex > index) {
                const stub = `[Elided stale read of ${filePath} — superseded by later turn]`;
                if (stub.length < originalText.length) {
                    savedChars += originalText.length - stub.length;
                    return makeTextResult(toolMsg, stub);
                }
            }
        }
        // Rule B: Verbose `bash` or `grep` output exceeding `maxLines`
        if (toolName === "bash" || toolName === "grep") {
            const lines = originalText.split("\n");
            if (lines.length > maxLines) {
                const exitMatch = originalText.match(/Exit code:\s*-?\d+/i);
                const errorLines = lines
                    .filter((line) => /\b(error|fail|failed|assertionerror|exception)\b|TS\d{4}/i.test(line))
                    .slice(0, 6);
                const header = exitMatch ? ` (${exitMatch[0]})` : "";
                const errorsBlock = errorLines.length > 0 ? `\n${errorLines.join("\n")}` : "";
                const stub = `[Elided ${lines.length} lines from ${toolName}${header}]${errorsBlock}`;
                if (stub.length < originalText.length) {
                    savedChars += originalText.length - stub.length;
                    return makeTextResult(toolMsg, stub);
                }
            }
        }
        return msg;
    });
    return { messages: resultMessages, savedChars };
}
//# sourceMappingURL=rule-elision.js.map