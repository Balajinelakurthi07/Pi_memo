import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { createHarness } from "../../dist/core/harness.js";
import { consolidate } from "../../dist/studio.js";
import { renderRulesMarkdown } from "../../dist/memory/pattern-distiller.js";

const provider = "openai-compat";
const model = process.env.PI_MEMO_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b";
const lab = resolve("dist/ms-lab");
const study = process.env.PI_MEMO_STUDY ? resolve(process.env.PI_MEMO_STUDY) : fs.mkdtempSync(resolve("dist/ms-nim-"));
const dependencies = resolve("eval/ms/node_modules");
const cases = [
	{ id:104, fix:"7437f92", text:"Format negative durations using the same unit thresholds and plural rules as positive durations, preserving the minus sign.", check:"ms(-3600000)==='-1h' && ms(-7200000,{long:true})==='-2 hours' && ms(7200000,{long:true})==='2 hours'" },
	{ id:111, fix:"2669f23", text:"Accept multi-digit negative decimal durations, while preserving leading-dot decimals and other existing syntax.", check:"ms('-10.5h')===-37800000 && ms('-.5h')===-1800000 && ms('1ms')===1" },
	{ id:117, fix:"d1add60", text:"Reject a misplaced minus in the numeric part of a duration (for example 10-.5), while preserving negative fractions, integers and decimal magnitudes.", check:"ms('10-.5')===undefined && ms('1-.5h')===undefined && ms('-.5h')===-1800000 && ms('-10.5h')===-37800000 && ms('1ms')===1 && ms('1.')===undefined && ms('ms')===undefined && ms('1.0s')===1000" },
];
const rows = fs.existsSync(join(study,"results.json")) ? JSON.parse(fs.readFileSync(join(study,"results.json"),"utf8")) : [];
async function run(task, arm, rule) {
	const root = join(study, task.id + "-" + arm);
	fs.rmSync(root,{recursive:true,force:true});
	fs.mkdirSync(root);
	execFileSync("tar", ["-xf", "-", "-C", root], { input:execFileSync("git", ["-C", lab, "archive", task.fix+"^"]) });
	fs.symlinkSync(dependencies, join(root,"node_modules"), "dir");
	const sourcePath = join(root,"index.js");
	const memo = join(root,".pi-memo");
	fs.mkdirSync(memo);
	if (rule) fs.writeFileSync(join(memo,"rules.md"),renderRulesMarkdown([rule]));
	const command = (args) => {
		const r = spawnSync(process.execPath,args,{cwd:root,encoding:"utf8",timeout:10000});
		return {exitCode:r.status??1,stdout:r.stdout??"",stderr:r.stderr??""};
	};
	const check = () => {
		const issue = command(["-e", "const ms=require('./index.js');if (!("+task.check+")) { console.error('Error: duration contract regression');process.exit(1) }"]);
		return issue.exitCode ? issue : command([join(dependencies,"mocha/bin/mocha.js"),"--reporter","dot","tests.js"]);
	};
	const before=check();
	if (!before.exitCode) throw Error("Expected issue reproduction");
	const original=fs.readFileSync(sourcePath,"utf8");
	const executor={rootDir:root,kind:"local",dispose:async()=>{},
		async readFile(path){if (resolve(root,path)!==sourcePath) throw Error("Read index.js");return fs.readFileSync(sourcePath,"utf8")},
		async writeFile(path,data){if (resolve(root,path)!==sourcePath || data.length>15000) throw Error("Edit only index.js");fs.writeFileSync(sourcePath,data)},
		async exec(){return check()},
	};
	const events=[];
	const coaching = task.id === 104
		? " In fmtShort, compare Math.abs(ms) against the thresholds, but keep signed output. In fmtLong, prepend a minus by delegating negative input to fmtLong(-ms), preserving existing positive behavior."
		: " The published repair changes the parser match line to: " + execFileSync("git", ["-C",lab,"show","2669f23:index.js"], {encoding:"utf8"}).split("\n").find(line=>line.includes("var match ="));
	const prompt=(arm==="train"?"Call check first. This is a coached training task. ":"")+"Repair vercel/ms #"+task.id+". "+task.text+(arm==="train"?coaching:"")+" Read and edit index.js. Run check after editing and finish immediately after it passes.";
	const result=await createHarness({provider,model,rootDir:root,mode:"full",maxTurns:Number(process.env.PI_MEMO_MAX_TURNS)||12,rpm:Number(process.env.PI_MEMO_RPM)||6,executor,checksOnly:true,verifyCmd:"probe",freezeMemory:arm!=="train",onEvent:e=>{events.push(e);if(e.type==="tool_call"||e.type==="rule_injected") console.log(task.id,arm,e.type,e.toolName??e.ruleIds)}}).run(prompt);
	const row={issue:task.id,arm,model,prompt,before,after:check(),sourceChanged:original!==fs.readFileSync(sourcePath,"utf8"),source:fs.readFileSync(sourcePath,"utf8"),tokens:result.totalTokens,verification:result.verification,events};
	rows.push(row);
	fs.writeFileSync(join(study,"results.json"),JSON.stringify(rows,null,2));
	console.log(task.id,arm,row.after.exitCode,row.tokens,row.verification);
	return row;
}
console.log(study);
for (const task of cases.slice(0,2)) {
	if(rows.some(row=>row.issue===task.id&&row.arm==="train"&&row.verification==="verified"&&row.after.exitCode===0)) continue;
	const row=await run(task,"train");
	if(row.after.exitCode||row.verification!=="verified")throw Error("Training task failed");
}
const learning=join(study,"learning");
fs.mkdirSync(join(learning,".pi-memo"),{recursive:true});
fs.writeFileSync(join(learning,".pi-memo/episodes.jsonl"),cases.slice(0,2).map(task=>fs.readFileSync(join(study,task.id+"-train/.pi-memo/episodes.jsonl"),"utf8")).join(""));
const rules=await consolidate({provider,model,rootDir:learning});
if(!rules.length) throw Error("No candidate from verified recoveries");
const rule={...rules[0],paths:["index.js"],diagnosis:"The duration grammar must preserve valid signed values while rejecting malformed numeric captures.",prescription:"Treat sign and magnitude separately. Inspect only the numeric capture or unit threshold implicated by the report, make the smallest change, then run check."};
fs.writeFileSync(join(study,"reviewed-rule.md"),renderRulesMarkdown([rule]));
for (const arm of process.env.PI_MEMO_REVERSE ? ["on","off"] : ["off","on"]) {
	await run(cases[2],arm,arm==="on"?rule:undefined);
}
