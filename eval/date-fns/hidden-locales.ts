import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = resolve(process.argv[2]);
const issue = Number(process.argv[3]);
const source = (file: string) => pathToFileURL(resolve(root, "pkgs/core/src", file)).href;
const { format } = await import(source("format/index.ts"));
const { parse } = await import(source("parse/index.ts"));
const isQuarter = issue === 4592 || issue === 4270;
if (!isQuarter && issue !== 4591) throw Error("Unsupported issue");
const locale = issue === 4270
	? (await import(source("locale/zh-CN/index.ts"))).zhCN
	: isQuarter
	? (await import(source("locale/is/index.ts"))).is
	: (await import(source("locale/pt-BR/index.ts"))).ptBR;
const checkCases = isQuarter
	? [0, 3, 6, 9].flatMap(month => (issue === 4270 ? ["QQQ", "QQQQ"] : ["QQQ", "qqq"]).map(token => ({ date: new Date(2024, month, 15), token })))
	: [11, 15, 16, 17].map(day => new Date(2019, 1, day))
		.flatMap(date => ["EEE", "EEEEEE"].map(token => ({ date, token })));
const cases = checkCases.map(({ date, token }) => {
	const label = format(date, token, { locale });
	const parsed = parse(label, token, date, { locale });
	return { token, label, passed: Number.isFinite(+parsed) &&
		(isQuarter ? parsed.getMonth() === date.getMonth() : parsed.getDay() === date.getDay()) };
});
if (isQuarter) {
	for (const [token, label] of issue === 4270 ? [["QQQ", "第一刻"], ["QQQQ", "第一刻钟"]] : [["QQQ", "q1"], ["qqq", "q1"]]) {
		const parsed = parse(label, token, new Date(2024, 0, 15), { locale });
		cases.push({ token, label, passed: parsed.getMonth() === 0 });
	}
}
if (!isQuarter) {
	for (let day = 1; day <= 5; day++) {
		const token = "EEEEEE";
		const label = String(day + 1);
		const parsed = parse(label, token, new Date(2019, 1, 11), { locale });
		cases.push({ token, label, passed: parsed.getDay() === day });
	}
}
const passed = cases.filter(item => item.passed).length;
console.log(JSON.stringify({ passed, failed: cases.length - passed, cases }));
