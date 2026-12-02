import * as path from "node:path";
const INSPECT_CMDS = new Set(["cat", "head", "tail", "sed"]);
function parseSedRange(script) {
    const range = script.match(/(\d+)\s*,\s*(\d+)\s*p/);
    if (range) {
        const start = Number(range[1]);
        const end = Number(range[2]);
        if (start > 0 && end >= start)
            return { start, end };
    }
    const single = script.match(/(\d+)\s*p/);
    if (single && Number(single[1]) > 0) {
        const line = Number(single[1]);
        return { start: line, end: line };
    }
    return { start: 1, end: Infinity };
}
export function extractInspectedFiles(command) {
    const results = [];
    for (const segment of command.split(/&&|\|\||[;|]/)) {
        // Match quoted strings or bare tokens; drop leading VAR=val assignments
        const tokens = (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^(['"])(.*)\1$/, "$2"));
        const cmdIdx = tokens.findIndex((t) => !/^[A-Za-z_]\w*=/.test(t));
        if (cmdIdx === -1)
            continue;
        const cmd = path.basename(tokens[cmdIdx]);
        if (!INSPECT_CMDS.has(cmd))
            continue;
        const args = tokens.slice(cmdIdx + 1);
        if (cmd === "sed" && args.some((a) => a === "-i" || a.startsWith("-i")))
            continue;
        let range = cmd === "head" ? { start: 1, end: 10 } : { start: 1, end: Infinity };
        let sedScript = "";
        let sawSedScript = false;
        const files = [];
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (arg === ">" || arg === ">>")
                break;
            if (cmd === "sed") {
                if (arg === "-e" || arg === "-f") {
                    if (arg === "-e" && args[i + 1])
                        sedScript += ` ${args[i + 1]}`;
                    sawSedScript = true;
                    i++;
                    continue;
                }
                if (arg.startsWith("-"))
                    continue;
                if (!sawSedScript) {
                    sedScript = arg;
                    sawSedScript = true;
                    continue;
                }
            }
            else {
                if ((arg === "-n" || arg === "-c") && args[i + 1]) {
                    if (cmd === "head" && arg === "-n" && Number(args[i + 1]) > 0) {
                        range = { start: 1, end: Number(args[i + 1]) };
                    }
                    i++;
                    continue;
                }
                if (cmd === "head" && /^-\d+$/.test(arg)) {
                    range = { start: 1, end: Number(arg.slice(1)) };
                    continue;
                }
                if (arg.startsWith("-"))
                    continue;
            }
            files.push(arg);
        }
        if (cmd === "sed")
            range = parseSedRange(sedScript);
        for (const file of files)
            results.push({ path: file, range });
    }
    return results;
}
export function extractInspectedFilePaths(command) {
    return extractInspectedFiles(command).map((item) => item.path);
}
export function hasSignificantOverlap(candidate, existing) {
    if (candidate.end === Infinity && existing.end === Infinity)
        return true;
    if (candidate.end === Infinity)
        return false;
    const overlapStart = Math.max(candidate.start, existing.start);
    const overlapEnd = Math.min(candidate.end, existing.end);
    if (overlapEnd < overlapStart)
        return false;
    const overlapLen = overlapEnd - overlapStart + 1;
    const candidateLen = candidate.end - candidate.start + 1;
    return overlapLen / candidateLen >= 0.5;
}
function getReadToolRange(args, defaultLimit) {
    const start = typeof args.offset === "number" && Number.isFinite(args.offset)
        ? Math.max(1, Math.floor(args.offset))
        : 1;
    const limit = typeof args.limit === "number" && Number.isFinite(args.limit)
        ? Math.min(defaultLimit, Math.max(1, Math.floor(args.limit)))
        : defaultLimit;
    return { start, end: start + limit - 1 };
}
function canonicalArgs(value) {
    if (value === null || value === undefined)
        return "null";
    if (typeof value !== "object")
        return JSON.stringify(value);
    if (Array.isArray(value))
        return `[${value.map(canonicalArgs).join(",")}]`;
    const obj = value;
    const pairs = Object.keys(obj)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${canonicalArgs(obj[k])}`);
    return `{${pairs.join(",")}}`;
}
export function createLoopDetector(options = {}) {
    const windowSize = options.windowSize ?? 6;
    const maxRepeats = options.maxRepeats ?? 2;
    const hardStopAt = options.hardStopAt ?? 5;
    const maxRedundantReads = options.maxRedundantReads ?? 3;
    const maxTotalReadsPerFile = options.maxTotalReadsPerFile ?? 10;
    const defaultReadLimit = options.defaultReadLimit ?? 200;
    let recentSignatures = [];
    let consecutiveBlocks = 0;
    const readStateByPath = new Map();
    function blockWithEscalation(reason) {
        consecutiveBlocks++;
        if (consecutiveBlocks >= hardStopAt) {
            return {
                block: true,
                terminate: true,
                reason: `Aborting run after ${consecutiveBlocks} consecutive blocked tool calls. Last block: ${reason}`,
            };
        }
        return { block: true, reason };
    }
    function checkReadThrash(rawPath, range) {
        const normalizedPath = path.normalize(rawPath.trim());
        if (!normalizedPath || normalizedPath === ".")
            return undefined;
        let state = readStateByPath.get(normalizedPath);
        if (!state) {
            state = { totalReads: 0, redundantReads: 0, ranges: [] };
            readStateByPath.set(normalizedPath, state);
        }
        const isRedundant = state.ranges.some((prev) => hasSignificantOverlap(range, prev));
        state.totalReads++;
        if (isRedundant) {
            state.redundantReads++;
        }
        else {
            state.ranges.push(range);
        }
        if ((isRedundant && state.redundantReads >= maxRedundantReads) ||
            state.totalReads >= maxTotalReadsPerFile) {
            return blockWithEscalation(`Loop detected: you have already read ${normalizedPath} multiple times without editing. State the root cause and apply your edit.`);
        }
        return undefined;
    }
    const beforeToolCall = async ({ toolCall, args }) => {
        // 1. Range-aware read-thrashing guard (`read` + bash `sed`/`cat`/`head`/`tail`)
        if (toolCall.name === "read" && typeof args.path === "string" && args.path.trim()) {
            const blocked = checkReadThrash(args.path, getReadToolRange(args, defaultReadLimit));
            if (blocked)
                return blocked;
        }
        else if (toolCall.name === "bash" && typeof args.command === "string") {
            for (const { path: filePath, range } of extractInspectedFiles(args.command)) {
                const blocked = checkReadThrash(filePath, range);
                if (blocked)
                    return blocked;
            }
        }
        // 2. Identical tool-call repetition guard
        const signature = `${toolCall.name}:${canonicalArgs(args)}`;
        const priorMatches = recentSignatures.filter((s) => s === signature).length;
        recentSignatures.push(signature);
        if (recentSignatures.length > windowSize)
            recentSignatures.shift();
        if (priorMatches >= hardStopAt) {
            return {
                block: true,
                terminate: true,
                reason: `Aborting run: "${toolCall.name}" was repeated ${priorMatches + 1} times with identical arguments.`,
            };
        }
        if (priorMatches >= maxRepeats) {
            return blockWithEscalation(`Loop detected: "${toolCall.name}" was already called ${priorMatches} times with identical arguments ` +
                `without modifying any files. Inspect the previous error output and try a different approach.`);
        }
        consecutiveBlocks = 0;
        return undefined;
    };
    const afterToolCall = async ({ toolCall, isError }) => {
        if (!isError && (toolCall.name === "write" || toolCall.name === "edit")) {
            recentSignatures = [];
            readStateByPath.clear();
            consecutiveBlocks = 0;
        }
        return undefined;
    };
    return { beforeToolCall, afterToolCall };
}
//# sourceMappingURL=loop-detector.js.map