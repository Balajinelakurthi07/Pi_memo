import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const study=resolve(process.argv[2]??'dist/validator-study-PuTBsT');
const probe=resolve('eval/validator/probe.mjs');
const cases=[['+96871212121',true],['+96891212121',true],['+96870123456',false],['+96861234567',false]];
const results=[];
for(const arm of ['off','on']){
  const root=join(study,`2502-${arm}`);
  const checks=cases.map(([number,expected])=>{
    const r=spawnSync(process.execPath,['--import','tsx',probe,root,'ar-OM',number,String(expected)],{encoding:'utf8'});
    return {number,expected,passed:r.status===0,stdout:r.stdout.trim()};
  });
  results.push({arm,passed:checks.filter(c=>c.passed).length,failed:checks.filter(c=>!c.passed).length,cases:checks});
}
fs.writeFileSync(join(study,'hidden-results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results.map(({arm,passed,failed})=>({arm,passed,failed})),null,2));
