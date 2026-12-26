import fs from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {createHarness} from '../../dist/core/harness.js';
import {renderRulesMarkdown} from '../../dist/memory/pattern-distiller.js';

const repo=resolve('dist/ms-lab');
const study=fs.mkdtempSync(resolve('dist/ms-distinct-'));
const base='d95e17fd75a93708c8a3daf5bb07bf649cd5931c';
const archive=execFileSync('git',['-C',repo,'archive',base]);
const dependencies=resolve('eval/ms/node_modules');
const mocha=join(dependencies,'mocha/bin/mocha.js');
const rows=[];
const rule={id:'R-duration-parser',confidence:0.8,triggerStack:['node'],triggerKeywords:['duration','parse','regex','invalid'],paths:['index.js'],diagnosis:'Duration regex changes can accept malformed minus and decimal combinations as well as reject valid negative decimals.',prescription:'For a duration parser regression, compare the failing input against the whole numeric capture, then tighten only that capture while retaining valid negative integers and fractions. Verify both rejected malformed and accepted valid forms.',sourceEpisodeIds:['ep_1798286346045_1','ep_1798286364228_2']};
const check=root=>{
  const script="const ms=require('./index.js');const bad=['10-.5','1-.5h','100-.25m'];const good=[['-.5h',-1800000],['-10.5h',-37800000],['1ms',1]];if(bad.some(x=>!Number.isNaN(Number(ms(x))))||good.some(([x,y])=>ms(x)!==y)){console.error('Error: malformed duration accepted or valid negative duration rejected');process.exit(1)}console.log('PASS')";
  const r=spawnSync(process.execPath,['-e',script],{cwd:root,encoding:'utf8',timeout:10000});
  return {exitCode:r.status??1,stdout:r.stdout||'',stderr:r.stderr||''};
};
const suite=root=>{const r=spawnSync(process.execPath,[mocha,'--reporter','dot','tests.js'],{cwd:root,encoding:'utf8',timeout:15000});return {exitCode:r.status??1,stdout:r.stdout||'',stderr:r.stderr||''}};
const run=async(arm)=>{
  const root=join(study,arm);fs.mkdirSync(root);
  execFileSync('tar',['-xf','-','-C',root],{input:archive});
  fs.symlinkSync(dependencies,join(root,'node_modules'),'dir');
  const state=join(root,'.pi-memo');fs.mkdirSync(state);
  if(arm==='on')fs.writeFileSync(join(state,'rules.md'),renderRulesMarkdown([rule]));
  const before=check(root);if(before.exitCode===0)throw Error('Expected baseline failure');
  const target=join(root,'index.js');const events=[];
  const sourceBefore=fs.readFileSync(target,'utf8');
  const executor={rootDir:root,kind:'local',dispose:async()=>{},
    async readFile(path){if(path!=='index.js')throw Error('Read index.js only');return fs.readFileSync(target,'utf8')},
    async writeFile(path,data){if(path!=='index.js'||data.length>12000)throw Error('Edit index.js only');fs.writeFileSync(target,data)},
    async exec(){return check(root)},
  };
  const prompt="Fix vercel/ms PR #117: the duration parser treats `10-.5` as valid. Reject that malformed number while preserving negative decimals such as `-.5h` and `-10.5h`. Read index.js, edit only the numeric matcher, run check, and finish.";
  let result;
  try{result=await createHarness({provider:'ollama',model:'qwen3.5:9b',rootDir:root,mode:'full',maxTurns:7,contextBudget:30000,rpm:200,executor,checksOnly:true,verifyCmd:'probe',freezeMemory:true,onEvent:e=>{events.push(e);if(e.type==='tool_call'||e.type==='rule_injected')console.log(arm,e.type,e.toolName??e.ruleIds)}}).run(prompt,AbortSignal.timeout(360000))}
  catch(error){result={totalTokens:events.reduce((sum,e)=>sum+(e.type==='turn_end'?(e.message?.usage?.totalTokens??0):0),0),verification:'aborted',error:String(error)}}
  const row={arm,prompt,before,after:check(root),suite:suite(root),sourceChanged:fs.readFileSync(target,'utf8')!==sourceBefore,tokens:result.totalTokens,verification:result.verification,events,source:fs.readFileSync(target,'utf8')};
  rows.push(row);fs.writeFileSync(join(study,'results.json'),JSON.stringify(rows,null,2));
  console.log(arm,row.after.exitCode,row.suite.exitCode,row.tokens,row.verification);
};
console.log('Study',study);
fs.writeFileSync(join(study,'reviewed-rule.md'),renderRulesMarkdown([rule]));
await run('off');await run('on');
