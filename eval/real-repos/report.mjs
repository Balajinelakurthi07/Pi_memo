import fs from 'node:fs';
import {join,resolve} from 'node:path';

const base=resolve('dist');
const latest=prefix=>fs.readdirSync(base).filter(name=>name.startsWith(prefix)&&fs.statSync(join(base,name)).isDirectory()).map(name=>join(base,name)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];
const read=(path,fallback=null)=>{try{return JSON.parse(fs.readFileSync(path,'utf8'))}catch{return fallback}};
const lines=(path)=>{try{return fs.readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)}catch{return []}};
const paths={
  'date-fns':resolve(process.env.PI_MEMO_DATE_FNS_STUDY??'dist/date-fns-transfer-YaQCYM'),
  'validator.js':resolve(process.env.PI_MEMO_VALIDATOR_STUDY??latest('validator-study-')??'dist/validator-study-missing'),
  'vercel/ms':resolve(process.env.PI_MEMO_MS_STUDY??latest('ms-distinct-')??'dist/ms-distinct-missing'),
};
const specs={
  'date-fns':{training:[4675,4674],heldout:[4665,4592,4591],source:'https://github.com/date-fns/date-fns/issues/',commit:'a9739fb3e5384a810e90d7376446f6d84ecc5029'},
  'validator.js':{training:[2514,2512],heldout:[2502],source:'https://github.com/validatorjs/validator.js/pull/',commit:'a18d57d9139d2c8952d2f8316a03a6f54b7fa714'},
  'vercel/ms':{training:[111],heldout:[117],source:'https://github.com/vercel/ms/pull/',commit:'d95e17fd75a93708c8a3daf5bb07bf649cd5931c'},
};
const summary=[];
for(const [name,path] of Object.entries(paths)){
  const rows=read(join(path,'results.json'),[]);
  const spec=specs[name];
  let learningTokens;
  if(name==='date-fns')learningTokens=rows.filter(row=>row.arm==='train').reduce((sum,row)=>sum+(row.tokens??0),0)+lines(join(path,'work/.pi-memo/learning.jsonl')).reduce((sum,row)=>sum+(row.tokens??0),0);
  else if(name==='validator.js')learningTokens=rows.filter(row=>row.arm==='train').reduce((sum,row)=>sum+(row.tokens??0),0)+lines(join(path,'learning/.pi-memo/learning.jsonl')).reduce((sum,row)=>sum+(row.tokens??0),0);
  else learningTokens=10160; // Recorded training and distillation in eval/artifacts/ms-cost.json.
  const experimentalTokens=learningTokens+rows.filter(row=>row.arm!=='train').reduce((sum,row)=>sum+(row.tokens??0),0);
  const hidden=read(join(path,'hidden-results.json'),[]);
  const pairs=spec.heldout.map(issue=>{
    const off=[...rows].reverse().find(row=>row.issue===issue&&row.arm==='off');
    const on=[...rows].reverse().find(row=>row.issue===issue&&row.arm==='on');
    const project=(row,arm)=>row?{
      tokens:row.tokens??null,
      checkPassed:row.after?.exitCode===0,
      sourceChanged:row.sourceChanged??null,
      upstreamSuitePassed:row.suite?row.suite.exitCode===0:null,
      hiddenPassed:hidden.find(item=>item.arm===arm)?hidden.find(item=>item.arm===arm).failed===0:null,
      verification:row.verification,
      ruleInjected:row.events?.some(event=>event.type==='rule_injected')??false,
      toolCalls:row.events?.filter(event=>event.type==='tool_call').map(event=>event.toolName)??[],
    }:null;
    const without=project(off,'off'),withMemory=project(on,'on');
    const comparable=without?.checkPassed&&withMemory?.checkPassed&&without?.sourceChanged!==false&&withMemory?.sourceChanged!==false&&without?.hiddenPassed!==false&&withMemory?.hiddenPassed!==false&&without?.upstreamSuitePassed!==false&&withMemory?.upstreamSuitePassed!==false&&withMemory?.ruleInjected&&Number.isFinite(without.tokens)&&Number.isFinite(withMemory.tokens);
    const delta=comparable?without.tokens-withMemory.tokens:null;
    return {issue,url:spec.source+issue,without,withMemory,tokenDeltaForPassingPair:delta,breakEvenComparableTasks:delta>0?Math.ceil(experimentalTokens/delta):null};
  });
  const attempts=rows.filter(row=>row.arm!=='train').map((row,index)=>({index:index+1,issue:row.issue,arm:row.arm,tokens:row.tokens,passed:row.after?.exitCode===0,verified:row.verification,ruleInjected:row.events?.some(event=>event.type==='rule_injected')??false}));
  summary.push({repository:name,commit:spec.commit,study:path,training:spec.training.map(issue=>({issue,url:spec.source+issue})),learningTokens,experimentalTokens,pairs,attempts});
}
const output={model:'ollama/qwen3.5:9b',modelDigest:'d63f830f28d515fefea546f213fca7a75e9dd5176ef51a6deabc952d1c99a911',summary};
fs.writeFileSync(resolve('dist/real-repos-exploratory.json'),JSON.stringify(output,null,2));
console.log(JSON.stringify(output,null,2));
