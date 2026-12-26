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
  {id:2502, locale:'ar-OM', number:'+96871212121', prior:'+96891212121', extra:[], invalid:'+96861234567', extraInvalid:['+96870123456'], request:'Oman mobile prefix 7 should be accepted as well as prefix 9'},
];
const runs = fs.existsSync(join(study,'results.json')) ? JSON.parse(fs.readFileSync(join(study,'results.json'),'utf8')) : [];
const archive = execFileSync('git',['-C',repo,'archive',base]);
const setup = id => {
  const root = join(study,id);
  fs.rmSync(root,{recursive:true,force:true});
  fs.mkdirSync(root);
  execFileSync('tar',['-xf','-','-C',root],{input:archive});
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
  const root = setup(`${task.id}-${arm}`);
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
  const prompt=`${arm==='train'?'Call check first. Then ':''}Fix validator.js PR #${task.id}: ${task.request}. The failing example is isMobilePhone('${task.number}', '${task.locale}'). Read ${sourcePath}, edit only that file, preserve all other locales, run check, and finish.`;
  let result;
  try{result=await createHarness({provider:'ollama',model:'qwen3.5:9b',rootDir:root,mode:'full',maxTurns:9,contextBudget:30000,rpm:200,executor,checksOnly:true,verifyCmd:'probe',freezeMemory:arm!=='train',onEvent:e=>{events.push(e);if(e.type==='rule_injected'||e.type==='tool_call')console.log(task.id,arm,e.type,e.toolName??e.ruleIds)}}).run(prompt,AbortSignal.timeout(500000))}
  catch(error){result={totalTokens:events.reduce((sum,e)=>sum+(e.type==='turn_end'?(e.message?.usage?.totalTokens??0):0),0),verification:'aborted',error:String(error)}}
  const row={issue:task.id,arm,prompt,before,after:score(root,task),sourceChanged:fs.readFileSync(target,'utf8')!==sourceBefore,tokens:result.totalTokens,verification:result.verification,events,source:fs.readFileSync(target,'utf8')};
  runs.push(row);fs.writeFileSync(join(study,'results.json'),JSON.stringify(runs,null,2));
  console.log(task.id,arm,row.after.exitCode,row.tokens,row.verification);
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
const candidates=await consolidate({rootDir:learningRoot,provider:'ollama',model:'qwen3.5:9b'});
fs.writeFileSync(join(study,'generated-candidates.json'),JSON.stringify(candidates,null,2));
console.log('Generated candidates',candidates.length);
// Human-reviewed generalization after two distinct verified recoveries.
const rule={id:'R-mobile-locale',confidence:0.85,triggerStack:['node','javascript'],triggerKeywords:['mobile','phone','locale','prefix','regex'],paths:[sourcePath],diagnosis:'A country-specific mobile matcher may reject a newly valid local prefix or number form.',prescription:'For isMobilePhone locale failures, compare the reported valid number against that locale regex. Make the smallest locale-specific change, retain old accepted forms, and run positive and negative checks.',sourceEpisodeIds};
fs.writeFileSync(join(study,'reviewed-rule.md'),renderRulesMarkdown([rule]));
for(const arm of process.env.PI_MEMO_RETRY_HELDOUT?['on','off']:['off','on']){
  if(!process.env.PI_MEMO_RETRY_HELDOUT&&runs.some(row=>row.issue===tasks[2].id&&row.arm===arm))continue;
  await run(tasks[2],arm,arm==='on'?rule:null);
}
