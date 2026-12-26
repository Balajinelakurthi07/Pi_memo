import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHarness } from '../../dist/core/harness.js';
import { consolidate } from '../../dist/studio.js';
import { renderRulesMarkdown } from '../../dist/memory/pattern-distiller.js';

const repo = resolve('dist/date-fns-lab');
const study = process.env.PI_MEMO_STUDY ? resolve(process.env.PI_MEMO_STUDY) : fs.mkdtempSync(resolve('dist/date-fns-transfer-'));
const work = join(study, 'work');
if (!fs.existsSync(work)) fs.cpSync(repo, work, { recursive:true, filter: p => p !== join(repo,'.git') });
const probe = join(study,'probe.ts');
fs.writeFileSync(probe,fs.readFileSync('eval/date-fns/probe.ts','utf8').replaceAll('../../dist/date-fns-lab','./work'));
const model = {provider:'ollama',model:'qwen3.5:9b'};
const tasks = [
 [4675,'ja-Hira','BC era with GGGG'],
 [4674,'cy','BC era with GGGG'],
 [4665,'fr','AD era with GGG'],
 [4592,'is','abbreviated quarter with QQQ'],
 [4591,'pt-BR','Monday with EEE'],
];
const rows = fs.existsSync(join(study,'results.json')) ? JSON.parse(fs.readFileSync(join(study,'results.json'),'utf8')) : [];
const state = join(work,'.pi-memo');
const run = async ([issue,locale,symptom],arm, regressions = []) => {
 const dir = 'pkgs/core/src/locale/'+locale+'/_lib/';
 const match = dir+'match/index.ts';
 const localize = dir+'localize/index.ts';
 const check = () => {
  let stdout = '', exitCode = 0;
  for (const id of [issue,...regressions]) {
   const r = spawnSync(process.execPath,['--import','tsx',probe,String(id)],{encoding:'utf8',timeout:10000});
   stdout += r.stdout || r.stderr || '';
   if(r.status !== 0) exitCode=1;
  }
  return {exitCode,stdout:exitCode?'Error: locale format parse round-trip mismatch\n'+stdout:stdout,stderr:''};
 };
 const before = check();
 const sourceBefore=fs.readFileSync(join(work,match),'utf8');
 const executor = {rootDir:work,kind:'local',dispose:async()=>{},
  async readFile(p){if(![match,localize].includes(p))throw Error('Read one of the two named locale files');return fs.readFileSync(join(work,p),'utf8');},
  async writeFile(p,data){if(p!==match||data.length>10000)throw Error('Edit only the locale matcher');fs.writeFileSync(join(work,p),data);},
  async exec(){return check();}
 };
 const events = [];
 const prompt = `${arm==='train'?'Call check first. Then ':''}Fix date-fns issue #${issue}: ${locale} rejects its own formatted ${symptom}. Read ${match} and ${localize}. Update only the matcher using a small exact edit. Preserve existing accepted spellings. Run check and finish.`;
 let result;
 try { result = await createHarness({...model,rootDir:work,mode:'full',maxTurns:7,contextBudget:30000,rpm:200,executor,checksOnly:true,verifyCmd:'probe',
 freezeMemory:arm!=='train',onEvent:e=>{events.push(e);if(e.type==='tool_call'||e.type==='rule_injected')console.log(issue,arm,e.type,e.toolName??e.ruleIds);}}).run(prompt,AbortSignal.timeout(360000)); }
 catch(error) { result={totalTokens:events.reduce((sum,e)=>sum+(e.type==='turn_end'?(e.message?.usage?.totalTokens??0):0),0),verification:'aborted',error:String(error)}; }
 const row={issue,arm,prompt,before,after:check(),sourceChanged:fs.readFileSync(join(work,match),'utf8')!==sourceBefore,tokens:result.totalTokens,verification:result.verification,events};
 rows.push(row);
 fs.writeFileSync(join(study,'results.json'),JSON.stringify(rows,null,2));
 fs.copyFileSync(join(work,match),join(study,`${issue}-${arm}.ts`));
 console.log(issue,arm,row.after.exitCode,row.tokens);
 return row;
};
console.log('Study',study);
const fixed=rows.filter(r=>r.arm==='train'&&r.after.exitCode===0&&r.verification==='verified').map(r=>r.issue);
for(const task of tasks.slice(0,2)){
 if(fixed.includes(task[0]))continue;
 const result=await run(task,'train',fixed);
 if(!result.after.exitCode && result.verification==='verified')fixed.push(task[0]);
}
const drafts=await consolidate({...model,rootDir:work});
if(!drafts.length)throw Error('No qualifying verified recoveries. Inspect saved runs.');
console.log('Original draft',drafts[0].prescription);
const rule=process.env.PI_MEMO_RULE_V2
 ? {...drafts[0],id:'R-02',diagnosis:'The locale parser may reject the exact label emitted by its own formatter, including meaningful spaces or punctuation.',prescription:'Format the reported value first. Compare the emitted label character for character, including spaces and punctuation, against the matcher for that token width. Add only the missing accepted form for the target locale, preserve old alternatives, and run a format-to-parse round trip.',paths:['pkgs/core/src/locale/**/_lib/match/index.ts']}
 : {...drafts[0],diagnosis:'Locale format and parse implementations can disagree about accepted labels.',prescription:'Compare localize output with match and parse patterns for the failing width. Update both matching layers as needed to accept the emitted label while preserving existing alternatives. Verify a format-to-parse round trip.',paths:['pkgs/core/src/locale/**/_lib/match/index.ts']};
fs.writeFileSync(join(study,process.env.PI_MEMO_RULE_V2?'reviewed-rule-v2.md':'reviewed-rule-v1.md'),renderRulesMarkdown([rule]));
const heldout=process.env.PI_MEMO_ALL ? tasks.slice(2) : tasks.slice(2,3);
for(const [i,task] of heldout.entries()){
 const matcher=join(work,'pkgs/core/src/locale',task[1],'_lib/match/index.ts');
 const original=execFileSync('git',['-C',repo,'show',`HEAD:pkgs/core/src/locale/${task[1]}/_lib/match/index.ts`]);
 for(const arm of i%2?['on','off']:['off','on']){
  if(rows.some(row=>row.issue===task[0]&&row.arm===arm))continue;
  fs.writeFileSync(matcher,original);
  fs.rmSync(join(state,'rules.md'),{force:true});
  if(arm==='on')fs.writeFileSync(join(state,'rules.md'),renderRulesMarkdown([rule]));
  await run(task,arm,fixed);
 }
 fs.writeFileSync(matcher,original);
}
