import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const study=resolve(process.argv[2]??'dist/date-fns-transfer-YaQCYM');
const root=join(study,'work');
const matcher=join(root,'pkgs/core/src/locale/fr/_lib/match/index.ts');
const original=fs.readFileSync(matcher);
const results=[];
try{
  for(const arm of ['off','on']){
    fs.copyFileSync(join(study,`4665-${arm}.ts`),matcher);
    const r=spawnSync(process.execPath,['--import','tsx',resolve('eval/date-fns/hidden.ts'),root],{encoding:'utf8',timeout:30000});
    const lines=(r.stdout??'').trim().split('\n');
    const summary=JSON.parse(lines.at(-1));
    results.push({arm,...summary,exitCode:r.status??1,cases:lines.slice(0,-1).map(JSON.parse),stderr:r.stderr});
  }
} finally {fs.writeFileSync(matcher,original)}
fs.writeFileSync(join(study,'hidden-results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results.map(({arm,passed,failed})=>({arm,passed,failed})),null,2));
