import { stripVTControlCharacters } from "node:util";

// Opt-in for a single trusted runner. Piped commands can return the exit status
// of the last stage even after a collection error. Unknown summaries fail closed.
export function testEvidence(output: string): string | undefined {
	const text = stripVTControlCharacters(output);
	if (
		/^\s*(?:=+\s*)?(?:no tests (?:ran|collected|found)|ERROR: file or directory not found)|^not ok\s|^Bail out!|^# (?:fail|cancelled) [1-9]|\b[1-9]\d* (?:failed|errors?)\b/im.test(
			text,
		)
	)
		return "The test log reports failure or no tests.";
	const tests = [...text.matchAll(/^# tests (\d+)\s*$/gm)];
	if (tests.length) {
		if (
			tests.length !== 1 ||
			!Number(tests[0][1]) ||
			!/^# pass [1-9]\d*\s*$/m.test(text) ||
			!/^# fail 0\s*$/m.test(text)
		)
			return "Expected a single Node TAP summary with passing tests.";
		return;
	}
	const pytest =
		/^\s*(?:=+\s*)?[1-9]\d* passed(?:, \d+ (?:warnings?|skipped|deselected|xfailed|xpassed))* in [\d.]+s(?:\s+\([\d:]+\))?(?:\s*=+)?\s*$/m;
	if (pytest.test(text)) return;
	return "No passing Node TAP or pytest summary. Check test discovery and reporter settings.";
}

export function verificationResult(
	result: { exitCode: number; stdout: string; stderr: string; timedOut?: boolean },
	requireTests = false,
) {
	const reason = result.timedOut
		? "Verification timed out."
		: result.exitCode !== 0
			? "Command exited with status " + result.exitCode + "."
			: requireTests
				? testEvidence(result.stdout + "\n" + result.stderr)
				: undefined;
	return { passed: !reason, reason };
}
