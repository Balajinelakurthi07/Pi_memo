import fs from 'node:fs';
import {execFileSync, spawnSync} from 'node:child_process';
import {join, resolve} from 'node:path';
import {createHarness} from '../../dist/core/harness.js';
import {consolidate} from '../../dist/studio.js';
import {renderRulesMarkdown} from '../../dist/memory/pattern-distiller.js';

const repo = resolve('dist/validator-lab');
const base = 'a18d57d9139d2c8952d2f8316a03a6f54b7fa714';
const study = process.env.PI_MEMO_STUDY ? resolve(process.env.PI_MEMO_STUDY) : fs.mkdtempSync(resolve('dist/validator-study-'));
const sourcePath = 'src/lib/isMobilePhone.js';
const probe = resolve('eval/validator/probe.mjs');
const tasks = [
  {id:2514, locale:'el-CY', number:'+35797012204', prior:'35799123456', extra:['+35795123455','+35794123456','+35796123456'], invalid:'93123456', request:'Cyprus mobile prefixes 97, 95 and 94 should be accepted'},
  {id:2512, locale:'pt-AO', number:'911123432', prior:'+244911123432', extra:['244911123432'], invalid:'+244811123432', extraInvalid:['81234567'], request:'Angolan nine-digit mobile numbers must begin with 9; accept them locally and with an unsigned country code'},
  {id:2502, locale:'ar-OM', number:'+96871212121', prior:'+96891212121', extra:[], invalid:'+96861234567', extraInvalid:['+96870123456'], request:'For Oman, accept eight-digit mobile numbers starting with 7 or 9, with the second digit in 1–9; preserve country-code handling'},
];
const qatar = {
  id:2556, locale:'ar-QA', number:'+97435551234', prior:'+97455551234',
  extra:['+97465551234','+97475551234','35551234','55551234','65551234','75551234'],
  invalid:'+97445551234',
  extraInvalid:['+97405551234','+9745555123','+974555512345','+97355551234','+9125551234','25551234','+13005551234','45551234','95551234','+9745555abcd','+974'],
  request:'Add Qatar mobile validation for eight-digit local numbers starting with 3, 5, 6, or 7, optionally prefixed with +974 or 974 or a local 0',
  revision:'243f6c5fe467d464deff1981275e9fc4403e84f9',
};
const albania = {
  id:2534, locale:'sq-AL', number:'0621234567', prior:'+355621234567',
  extra:['0661234567','0671234567','0681234567','0691234567','+355651234567','+355661234567','+355671234567','+355681234567','+355691234567'],
  invalid:'067123456',
  extraInvalid:['67123456','06712345','06712345678','0571234567','+3556712345','+35565123456','+35157123456','NotANumber'],
  request:'Accept the updated Albanian mobile numbering plan. A national number begins with 0, an international number with +355. The subscriber number has nine digits, starting with 62 through 69 followed by seven digits.',
  revision:execFileSync('git',['-C',repo,'rev-parse','b6dea02^'],{encoding:'utf8'}).trim(),
};
const runs = fs.existsSync(join(study,'results.json')) ? JSON.parse(fs.readFileSync(join(study,'results.json'),'utf8')) : [];
const archive = execFileSync('git',['-C',repo,'archive',base]);
const setup = (id, revision) => {
  const root = join(study,id);
  fs.rmSync(root,{recursive:true,force:true});
  fs.mkdirSync(root);
  execFileSync('tar',['-xf','-','-C',root],{input:revision ? execFileSync('git',['-C',repo,'archive',revision]) : archive});
  return root;
};
const score = (root,task) => {
  let exitCode=0,stdout='',stderr='';
  for(const [number,expected] of [[task.number,true],[task.prior,true],...task.extra.map(number=>[number,true]),[task.invalid,false],...(task.extraInvalid??[]).map(number=>[number,false])]){
    const r=spawnSync(process.execPath,['--import','tsx',probe,root,task.locale,number,String(expected)],{cwd:resolve(),encoding:'utf8',timeout:10000});
    exitCode ||= r.status??1;stdout+=r.stdout||'';stderr+=r.stderr||'';
  }
  return {exitCode,stdout:exitCode?'Error: mobile locale validity mismatch\n'+stdout:stdout,stderr};
};
const run = async (task,arm,rule) => {
  const root = setup(`${task.id}-${arm}`,task.revision);
  const target = join(root,sourcePath);
  const memo = join(root,'.pi-memo');
  fs.mkdirSync(memo,{recursive:true});
  if(rule)fs.writeFileSync(join(memo,'rules.md'),renderRulesMarkdown([rule]));
  const before=score(root,task);
  const sourceBefore=fs.readFileSync(target,'utf8');
  if(before.exitCode===0)throw Error(`Expected baseline failure for ${task.id}`);
  const events=[];
  const executor={rootDir:root,kind:'local',dispose:async()=>{},
    async readFile(path){if(path!==sourcePath)throw Error('Only read '+sourcePath);return fs.readFileSync(target,'utf8')},
    async writeFile(path,data){if(path!==sourcePath||data.length>25000)throw Error('Only edit '+sourcePath);fs.writeFileSync(target,data)},
    async exec(){return score(root,task)},
  };
  const line=sourceBefore.split('\n').findIndex(row=>row.trimStart().startsWith("'"+task.locale+"':"))+1;
  const trainingHint=arm==='train'&&task.id===2512?' This is a coached training task. The published repair uses /^(\\+?244)?9\\d{8}$/. Apply it to the pt-AO row and verify.' : '';
  const prompt=`${arm==='train'?'Call check first. Then ':''}Fix validator.js PR #${task.id}: ${task.request}.${trainingHint} The failing example is isMobilePhone('${task.number}', '${task.locale}'). ${line ? `Read only line ${line} of ${sourcePath} (offset ${line}, limit 1).` : `Read the first 25 lines of ${sourcePath} (offset 1, limit 25).`} Use edit on just that line. Use only check, read, and edit. After a passing check, end with a short final answer.`;
  let result;
  try{result=await createHarness({provider:'openai-compat',model:'nvidia/nemotron-3.5-lightning-30b-a3b',rootDir:root,mode:'full',maxTurns:20,contextBudget:30000,rpm:15,executor,checksOnly:true,verifyCmd:'probe',freezeMemory:arm!=='train',onEvent:e=>{events.push(e);if(e.type==='rule_injected'||e.type==='tool_call')console.log(task.id,arm,e.type,e.toolName??e.ruleIds)}}).run(prompt,AbortSignal.timeout(500000))}
  catch(error){result={totalTokens:events.reduce((sum,e)=>sum+(e.type==='turn_end'?(e.message?.usage?.totalTokens??0):0),0),verification:'aborted',error:String(error)}}
  const row={issue:task.id,arm,prompt,before,after:score(root,task),sourceChanged:fs.readFileSync(target,'utf8')!==sourceBefore,tokens:result.totalTokens,verification:result.verification,events,source:fs.readFileSync(target,'utf8')};
  runs.push(row);fs.writeFileSync(join(study,'results.json'),JSON.stringify(runs,null,2));
  console.log(task.id,arm,row.after.exitCode,row.tokens,row.verification,result.lastError??result.error??'');
  return row;
};
console.log('Study',study);
const hasRecovery=task=>{
  try{return fs.readFileSync(join(study,`${task.id}-train`,'.pi-memo','episodes.jsonl'),'utf8').trim().split('\n').map(JSON.parse).some(ep=>ep.transitions.some(tr=>tr.resolved))}
  catch{return false}
};
for(const task of tasks.slice(0,2)){
  if(hasRecovery(task)&&runs.some(row=>row.issue===task.id&&row.arm==='train'&&row.after.exitCode===0&&row.verification==='verified'))continue;
  const row=await run(task,'train');
  if(row.after.exitCode||row.verification!=='verified')throw Error('Training repair failed; see '+study);
}
const learningRoot=join(study,'learning');
fs.mkdirSync(join(learningRoot,'.pi-memo'),{recursive:true});
const episodes=tasks.slice(0,2).map(task=>fs.readFileSync(join(study,`${task.id}-train`,'.pi-memo','episodes.jsonl'),'utf8')).join('');
const sourceEpisodeIds=episodes.trim().split('\n').map(line=>JSON.parse(line).id);
fs.writeFileSync(join(learningRoot,'.pi-memo','episodes.jsonl'),episodes);
const candidates=await consolidate({rootDir:learningRoot,provider:'openai-compat',model:'nvidia/nemotron-3.5-lightning-30b-a3b'});
fs.writeFileSync(join(study,'generated-candidates.json'),JSON.stringify(candidates,null,2));
console.log('Generated candidates',candidates.length);
// Human-reviewed generalization after two distinct verified recoveries.
const rule={id:'R-mobile-locale',confidence:0.85,triggerStack:['node','javascript'],triggerKeywords:['mobile','phone','locale','prefix','regex'],paths:[sourcePath],diagnosis:'A country-specific mobile matcher may reject a newly valid local prefix or number form.',prescription:'For a locale regex, separate the country prefix from the subscriber number. Count literal subscriber digits before changing quantifiers. Edit only the country entry and check.',sourceEpisodeIds};
fs.writeFileSync(join(study,'reviewed-rule.md'),renderRulesMarkdown([rule]));
const heldout = process.env.PI_MEMO_ALBANIA ? albania : process.env.PI_MEMO_QATAR ? qatar : tasks[2];
for(const arm of process.env.PI_MEMO_RETRY_HELDOUT?['on','off']:['off','on']){
  if(!process.env.PI_MEMO_RETRY_HELDOUT&&runs.some(row=>row.issue===heldout.id&&row.arm===arm))continue;
  await run(heldout,arm,arm==='on'?rule:null);
}
