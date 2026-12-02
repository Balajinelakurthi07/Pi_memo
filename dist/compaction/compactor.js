import { estimateTokens, runStructuredHandoff } from "./handoff-summary.js";
import { elideStaleToolOutputs } from "./rule-elision.js";
export function createTwoStageCompactor(options) {
    const cooldownTurns = options.cooldownTurns ?? 5;
    const stage1TriggerRatio = options.stage1TriggerRatio ?? 0.60;
    const highWatermarkRatio = options.highWatermarkRatio ?? options.triggerRatio ?? 0.80;
    const lowWatermarkRatio = options.lowWatermarkRatio ?? options.triggerRatio ?? 0.70;
    const minReductionRatio = options.minReductionRatio ?? 0.10;
    let turnCounter = 0;
    let lastStage2Turn = -Infinity;
    return async (lastTurn) => {
        turnCounter++;
        const tokensBefore = estimateTokens(lastTurn.context.messages);
        // Gate Stage-1 elision behind 60% of contextBudget to preserve cloud prompt cache prefixes
        if (tokensBefore < options.contextBudget * stage1TriggerRatio) {
            return {
                compaction: {
                    didCompact: false,
                    stage: null,
                    tokensBefore,
                    tokensAfter: tokensBefore,
                },
            };
        }
        // Stage 1: Deterministic rule-based elision (0 LLM calls), protecting last 4 turns by default
        const stage1 = elideStaleToolOutputs(lastTurn.context.messages, {
            ...options,
            keepRecentTurns: options.keepRecentTurns ?? 4,
        });
        const tokensAfterStage1 = estimateTokens(stage1.messages);
        // Stage 2: Structured LLM handoff only if cooldown elapsed AND tokens > 80% AND Stage 1 didn't drop below 70%
        const cooldownOk = turnCounter - lastStage2Turn >= cooldownTurns;
        const exceedsHighWatermark = tokensBefore > options.contextBudget * highWatermarkRatio;
        const stage1StillAboveLowWatermark = tokensAfterStage1 > options.contextBudget * lowWatermarkRatio;
        let finalMessages = stage1.messages;
        let stage2Compacted = false;
        if (cooldownOk && exceedsHighWatermark && stage1StillAboveLowWatermark) {
            const stage2 = await runStructuredHandoff(stage1.messages, {
                ...options,
                keepRecentTurns: options.keepRecentTurns ?? 4,
                triggerRatio: lowWatermarkRatio,
            });
            if (stage2.state) {
                finalMessages = stage2.messages;
                stage2Compacted = true;
                lastStage2Turn = turnCounter;
            }
        }
        const tokensAfter = estimateTokens(finalMessages);
        const reductionRatio = tokensBefore > 0 ? (tokensBefore - tokensAfter) / tokensBefore : 0;
        const didCompact = (stage2Compacted || stage1.savedChars > 0) && reductionRatio >= minReductionRatio;
        if (!didCompact) {
            return {
                compaction: {
                    didCompact: false,
                    stage: null,
                    tokensBefore,
                    tokensAfter: tokensBefore,
                },
            };
        }
        return {
            context: {
                ...lastTurn.context,
                messages: finalMessages,
            },
            compaction: {
                didCompact: true,
                stage: stage2Compacted ? 2 : 1,
                tokensBefore,
                tokensAfter,
            },
        };
    };
}
//# sourceMappingURL=compactor.js.map