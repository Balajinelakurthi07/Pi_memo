import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const root=resolve(process.argv[2] ?? 'dist/date-fns-lab');
const source=(path:string)=>pathToFileURL(`${root}/pkgs/core/src/${path}`).href;
const {format}=await import(source('format/index.ts'));
const {parse}=await import(source('parse/index.ts'));
let passed=0,failed=0;
for(const [folder,name] of [['fr','fr'],['fr-CA','frCA'],['fr-CH','frCH']] as const){
  const locale=(await import(source(`locale/${folder}/index.ts`)))[name];
  for(const date of [new Date(-43,0,15),new Date(2024,0,15)]){
    for(const width of ['G','GG','GGG']){
      const pattern=`yyyy-MM-dd ${width}`;
      const formatted=format(date,pattern,{locale});
      const parsed=parse(formatted,pattern,new Date(2000,0,1),{locale});
      const good=!Number.isNaN(+parsed)&&format(parsed,pattern,{locale})===formatted;
      if(good)passed++;else failed++;
      console.log(JSON.stringify({locale:folder,pattern,formatted,good}));
    }
  }
}
console.log(JSON.stringify({passed,failed}));
if(failed)process.exitCode=1;
