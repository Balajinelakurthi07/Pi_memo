import fs from 'node:fs'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
const root=resolve(process.argv[2] || 'dist/date-fns-transfer-YaQCYM')
const rows=JSON.parse(fs.readFileSync(root+'/results.json','utf8'))
const issues={4675:'Japanese Hiragana era',4674:'Welsh BC era',4665:'French era abbreviation',4592:'Icelandic quarter',4591:'Brazilian Portuguese weekday'}
const learningFile=root+'/work/.pi-memo/learning.jsonl'
const learning=fs.existsSync(learningFile)?fs.readFileSync(learningFile,'utf8').trim().split('\n').map(JSON.parse):[]
const report={repository:'date-fns/date-fns',commit:execFileSync('git',['-C','dist/date-fns-lab','rev-parse','HEAD'],{encoding:'utf8'}).trim(),issues:Object.fromEntries(Object.entries(issues).map(([id,name])=>[id,{name,url:'https://github.com/date-fns/date-fns/issues/'+id}])),runs:rows.map(r=>({issue:r.issue,arm:r.arm,tokens:r.tokens,verified:r.verification,passed:r.after.exitCode===0,ruleDelivered:r.events.some(e=>e.type==='rule_injected'),toolCalls:r.events.filter(e=>e.type==='tool_call').map(e=>e.toolName)})),learningTokens:rows.filter(r=>r.arm==='train').reduce((s,r)=>s+r.tokens,0)+learning.reduce((s,r)=>s+(r.tokens??0),0)}
fs.writeFileSync(root+'/report.json',JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2))
