export interface Trial {
	tokens: number;
	passed: boolean;
	injected: boolean;
}

export interface Pair {
	off: Trial;
	on: Trial;
}

// Both arms are experimental overhead. Their difference estimates future reuse,
// and is never added back as a saving on the experiment itself.
export function evaluateRule(pairs: Pair[], learningTokens: number, reviewed: boolean) {
	if (!pairs.length) throw Error("At least one completed pair is required");
	const costs = [learningTokens, ...pairs.flatMap(({ off, on }) => [off.tokens, on.tokens])];
	if (costs.some(cost => !Number.isSafeInteger(cost) || cost < 0))
		throw Error("Missing or invalid token usage");
	const baseline = pairs.reduce((sum, pair) => sum + pair.off.tokens, 0);
	const assisted = pairs.reduce((sum, pair) => sum + pair.on.tokens, 0);
	const evaluation = baseline + assisted;
	const investment = learningTokens + evaluation;
	const comparable = pairs.every(({off, on}) => off.passed && on.passed && on.injected && !off.injected);
	const savingsPerReuse = comparable ? (baseline - assisted) / pairs.length : null;
	const breakEven = savingsPerReuse && savingsPerReuse > 0 ? Math.ceil(investment / savingsPerReuse) : null;
	let decision = "review";
	if (pairs.some(({off, on}) => off.passed && !on.passed && on.injected && !off.injected)) {
		decision = "withhold";
	} else if (reviewed && comparable && pairs.length >= 2 && pairs.every(p => p.on.tokens < p.off.tokens)) {
		decision = "keep";
	}
	return {decision, reviewed, pairs: pairs.length, baseline, assisted, learningTokens, evaluation,
		investment, savingsPerReuse, breakEven};
}
