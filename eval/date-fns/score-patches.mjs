import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const study=resolve(process.argv[2]??'dist/date-fns-transfer-YaQCYM');
const root=join(study,'work');
const issue=Number(process.argv[3]??4665);
const locale={4665:'fr',4592:'is',4591:'pt-BR',4270:'zh-CN'}[issue];
if(!locale)throw Error('Unsupported date-fns issue');
const matcher=join(root,'pkgs/core/src/locale',locale,'_lib/match/index.ts');
const original=fs.readFileSync(matcher);
const results=[];
try{
  for(const arm of ['off','on']){
    fs.copyFileSync(join(study,`${issue}-${arm}.ts`),matcher);
    const r=spawnSync(process.execPath,['--import','tsx',resolve(issue===4665?'eval/date-fns/hidden.ts':'eval/date-fns/hidden-locales.ts'),root,String(issue)],{encoding:'utf8',timeout:30000});
    const lines=(r.stdout??'').trim().split('\n');
    const summary=JSON.parse(lines.at(-1));
    results.push({arm,...summary,exitCode:r.status??1,cases:summary.cases??lines.slice(0,-1).map(JSON.parse),stderr:r.stderr});
  }
} finally {fs.writeFileSync(matcher,original)}
fs.writeFileSync(join(study,issue===4665?'hidden-results.json':`hidden-${issue}.json`),JSON.stringify(results,null,2));
console.log(JSON.stringify(results.map(({arm,passed,failed})=>({arm,passed,failed})),null,2));
